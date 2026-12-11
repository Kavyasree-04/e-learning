BEGIN;

-- Required by the GiST exclusion constraints below. Installation errors abort this transaction;
-- scheduling is not enabled with an application-only overlap fallback.
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE UNIQUE INDEX IF NOT EXISTS dq_mentor_assignment_identity_unique
  ON dataquest.dq_mentor_learner_assignments (id, mentor_id, learner_id);

CREATE TABLE IF NOT EXISTS dataquest.dq_mentor_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id UUID NOT NULL,
  mentor_id UUID NOT NULL,
  learner_id UUID NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  duration_minutes SMALLINT NOT NULL CHECK (duration_minutes IN (15, 30, 45, 60)),
  time_zone TEXT NOT NULL CHECK (length(btrim(time_zone)) BETWEEN 1 AND 100),
  meeting_url TEXT CHECK (meeting_url IS NULL OR (length(meeting_url) <= 2048 AND meeting_url ~ '^https://[^[:space:]]+$' AND meeting_url !~ '^https://[^/?#]*@')),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'cancelled', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dq_mentor_session_participants_distinct CHECK (mentor_id <> learner_id),
  CONSTRAINT dq_mentor_session_duration_consistent CHECK (
    ends_at > starts_at AND ends_at = starts_at + duration_minutes * interval '1 minute'
  ),
  CONSTRAINT dq_mentor_session_assignment_participants_fk
    FOREIGN KEY (assignment_id, mentor_id, learner_id)
    REFERENCES dataquest.dq_mentor_learner_assignments(id, mentor_id, learner_id) ON DELETE RESTRICT,
  CONSTRAINT dq_mentor_sessions_mentor_no_overlap
    EXCLUDE USING gist (mentor_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
    WHERE (status = 'scheduled'),
  CONSTRAINT dq_mentor_sessions_learner_no_overlap
    EXCLUDE USING gist (learner_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
    WHERE (status = 'scheduled')
);
CREATE INDEX IF NOT EXISTS dq_mentor_sessions_assignment_start_idx
  ON dataquest.dq_mentor_sessions (assignment_id, starts_at DESC);
CREATE INDEX IF NOT EXISTS dq_mentor_sessions_mentor_start_idx
  ON dataquest.dq_mentor_sessions (mentor_id, starts_at DESC);
CREATE INDEX IF NOT EXISTS dq_mentor_sessions_learner_start_idx
  ON dataquest.dq_mentor_sessions (learner_id, starts_at DESC);

CREATE TABLE IF NOT EXISTS dataquest.dq_mentor_session_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES dataquest.dq_mentor_sessions(id) ON DELETE RESTRICT,
  actor_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (action IN ('created', 'rescheduled', 'cancelled', 'completed')),
  old_starts_at TIMESTAMPTZ,
  new_starts_at TIMESTAMPTZ,
  old_ends_at TIMESTAMPTZ,
  new_ends_at TIMESTAMPTZ,
  old_time_zone TEXT,
  new_time_zone TEXT,
  old_meeting_url TEXT,
  new_meeting_url TEXT,
  old_status TEXT CHECK (old_status IS NULL OR old_status IN ('scheduled', 'cancelled', 'completed')),
  new_status TEXT NOT NULL CHECK (new_status IN ('scheduled', 'cancelled', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dq_mentor_session_event_state_valid CHECK (
    (action = 'created' AND old_status IS NULL AND new_status = 'scheduled' AND new_starts_at IS NOT NULL AND new_ends_at IS NOT NULL) OR
    (action = 'rescheduled' AND old_status = 'scheduled' AND new_status = 'scheduled' AND old_starts_at IS NOT NULL AND new_starts_at IS NOT NULL AND old_ends_at IS NOT NULL AND new_ends_at IS NOT NULL) OR
    (action = 'cancelled' AND old_status = 'scheduled' AND new_status = 'cancelled') OR
    (action = 'completed' AND old_status = 'scheduled' AND new_status = 'completed')
  )
);
CREATE INDEX IF NOT EXISTS dq_mentor_session_events_history_idx
  ON dataquest.dq_mentor_session_events (session_id, created_at DESC, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS dq_mentor_session_one_created_event_idx
  ON dataquest.dq_mentor_session_events (session_id) WHERE action = 'created';

CREATE OR REPLACE FUNCTION dataquest.enforce_mentor_session_write()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Session history is retained';
  END IF;
  IF TG_OP = 'INSERT' AND NEW.status <> 'scheduled' THEN
    RAISE EXCEPTION 'New sessions must be scheduled';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.assignment_id IS DISTINCT FROM OLD.assignment_id
       OR NEW.mentor_id IS DISTINCT FROM OLD.mentor_id OR NEW.learner_id IS DISTINCT FROM OLD.learner_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Session identity is immutable';
    END IF;
    IF OLD.status <> 'scheduled' THEN
      RAISE EXCEPTION 'Only scheduled sessions can be changed';
    END IF;
    IF NEW.status = 'completed' AND NEW.ends_at > now() THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A session cannot be completed before it ends';
    END IF;
  END IF;
  IF NEW.status = 'scheduled' AND
     (NEW.starts_at < now() + interval '15 minutes' OR NEW.starts_at > now() + interval '90 days') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Scheduled session time is outside the allowed booking window';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_mentor_session_write_guard ON dataquest.dq_mentor_sessions;
CREATE TRIGGER dq_mentor_session_write_guard
  BEFORE INSERT OR UPDATE OR DELETE ON dataquest.dq_mentor_sessions
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_mentor_session_write();

CREATE OR REPLACE FUNCTION dataquest.enforce_mentor_session_event()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  session_mentor UUID;
  session_status TEXT;
  session_starts_at TIMESTAMPTZ;
  session_ends_at TIMESTAMPTZ;
  session_time_zone TEXT;
  session_meeting_url TEXT;
  actor_role TEXT;
  actor_status TEXT;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Session events are append-only';
  END IF;
  SELECT s.mentor_id, s.status, s.starts_at, s.ends_at, s.time_zone, s.meeting_url, l.role, l.account_status
    INTO session_mentor, session_status, session_starts_at, session_ends_at, session_time_zone, session_meeting_url, actor_role, actor_status
  FROM dataquest.dq_mentor_sessions s
  JOIN dataquest.dq_learners l ON l.id = s.mentor_id
  WHERE s.id = NEW.session_id;
  IF NOT FOUND OR NEW.actor_id <> session_mentor OR actor_role <> 'mentor' OR actor_status <> 'active' THEN
    RAISE EXCEPTION 'Session event actor is not authorized';
  END IF;
  IF NEW.new_status <> session_status OR NEW.new_starts_at IS DISTINCT FROM session_starts_at
     OR NEW.new_ends_at IS DISTINCT FROM session_ends_at OR NEW.new_time_zone IS DISTINCT FROM session_time_zone
     OR NEW.new_meeting_url IS DISTINCT FROM session_meeting_url THEN
    RAISE EXCEPTION 'Session event does not match the saved session';
  END IF;
  IF NEW.action = 'completed' AND session_ends_at > now() THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A session cannot be completed before it ends';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_mentor_session_event_guard ON dataquest.dq_mentor_session_events;
CREATE TRIGGER dq_mentor_session_event_guard
  BEFORE INSERT OR UPDATE OR DELETE ON dataquest.dq_mentor_session_events
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_mentor_session_event();

COMMIT;
