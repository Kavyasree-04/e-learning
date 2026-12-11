CREATE SCHEMA IF NOT EXISTS dataquest;

CREATE TABLE IF NOT EXISTS dataquest.dq_learners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL DEFAULT 'Learner',
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student','mentor')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE dataquest.dq_learners ADD COLUMN IF NOT EXISTS password_hash TEXT;
ALTER TABLE dataquest.dq_learners ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE dataquest.dq_learners ADD COLUMN IF NOT EXISTS account_status TEXT NOT NULL DEFAULT 'active';
CREATE TABLE IF NOT EXISTS dataquest.dq_auth_sessions (
  token_hash TEXT PRIMARY KEY,
  learner_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS dataquest.dq_password_resets (
  token_hash TEXT PRIMARY KEY,
  learner_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS dataquest.dq_day_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  day_number INTEGER NOT NULL CHECK (day_number BETWEEN 1 AND 90),
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','completed')),
  task_response TEXT NOT NULL DEFAULT '',
  xp_earned INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (learner_id, day_number)
);
CREATE TABLE IF NOT EXISTS dataquest.dq_quiz_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  day_number INTEGER NOT NULL CHECK (day_number BETWEEN 1 AND 90),
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'abandoned')),
  score INTEGER,
  total_questions INTEGER NOT NULL CHECK (total_questions BETWEEN 1 AND 50),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at TIMESTAMPTZ,
  CONSTRAINT dq_quiz_attempt_score_valid CHECK (score IS NULL OR (score >= 0 AND score <= total_questions)),
  CONSTRAINT dq_quiz_attempt_submission_consistent CHECK (
    (status = 'in_progress' AND score IS NULL AND submitted_at IS NULL) OR
    (status = 'submitted' AND score IS NOT NULL AND submitted_at IS NOT NULL) OR
    (status = 'abandoned' AND score IS NULL AND submitted_at IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS dq_quiz_attempts_learner_day_idx
  ON dataquest.dq_quiz_attempts (learner_id, day_number, started_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS dq_quiz_attempts_one_active_per_learner_day
  ON dataquest.dq_quiz_attempts (learner_id, day_number)
  WHERE status = 'in_progress';
CREATE TABLE IF NOT EXISTS dataquest.dq_quiz_attempt_questions (
  attempt_id UUID NOT NULL REFERENCES dataquest.dq_quiz_attempts(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL CHECK (question_id ~ '^day-[1-9][0-9]?-q-[1-9][0-9]*$'),
  correct_option_index SMALLINT NOT NULL CHECK (correct_option_index BETWEEN 0 AND 3),
  submitted_option_index SMALLINT CHECK (submitted_option_index BETWEEN 0 AND 3),
  option_order SMALLINT[] NOT NULL DEFAULT ARRAY[0, 1, 2, 3]::SMALLINT[] CHECK (
    cardinality(option_order) = 4 AND
    array_position(option_order, 0::SMALLINT) IS NOT NULL AND
    array_position(option_order, 1::SMALLINT) IS NOT NULL AND
    array_position(option_order, 2::SMALLINT) IS NOT NULL AND
    array_position(option_order, 3::SMALLINT) IS NOT NULL
  ),
  PRIMARY KEY (attempt_id, question_id)
);
CREATE OR REPLACE FUNCTION dataquest.enforce_quiz_attempt_submission_complete()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'submitted' AND (OLD.status <> 'submitted' OR NEW.score IS DISTINCT FROM OLD.score OR NEW.total_questions IS DISTINCT FROM OLD.total_questions) THEN
    IF (SELECT count(*) FROM dataquest.dq_quiz_attempt_questions WHERE attempt_id = NEW.id) <> NEW.total_questions
       OR (SELECT count(*) FROM dataquest.dq_quiz_attempt_questions WHERE attempt_id = NEW.id AND submitted_option_index IS NOT NULL) <> NEW.total_questions
       OR (SELECT count(*) FROM dataquest.dq_quiz_attempt_questions WHERE attempt_id = NEW.id AND submitted_option_index = correct_option_index) <> NEW.score THEN
      RAISE EXCEPTION 'Quiz attempt cannot be submitted until all answers are saved';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_quiz_attempt_submission_complete ON dataquest.dq_quiz_attempts;
CREATE TRIGGER dq_quiz_attempt_submission_complete
  BEFORE UPDATE OF status, score, total_questions ON dataquest.dq_quiz_attempts
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_quiz_attempt_submission_complete();

CREATE OR REPLACE FUNCTION dataquest.prevent_submitted_quiz_answer_changes()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_status TEXT;
  target_attempt UUID;
BEGIN
  IF TG_OP = 'UPDATE' AND (
    NEW.attempt_id IS DISTINCT FROM OLD.attempt_id OR
    NEW.question_id IS DISTINCT FROM OLD.question_id OR
    NEW.correct_option_index IS DISTINCT FROM OLD.correct_option_index OR
    NEW.option_order IS DISTINCT FROM OLD.option_order
  ) THEN RAISE EXCEPTION 'Quiz question identity and answer key are immutable'; END IF;
  target_attempt := CASE WHEN TG_OP = 'INSERT' THEN NEW.attempt_id ELSE OLD.attempt_id END;
  SELECT status INTO parent_status FROM dataquest.dq_quiz_attempts WHERE id = target_attempt;
  IF TG_OP = 'DELETE' THEN
    IF parent_status = 'submitted' AND pg_trigger_depth() <= 1 THEN RAISE EXCEPTION 'Submitted quiz answers cannot be deleted'; END IF;
    RETURN OLD;
  END IF;
  IF parent_status = 'submitted' THEN RAISE EXCEPTION 'Submitted quiz answers are immutable'; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_quiz_answers_immutable_after_submit ON dataquest.dq_quiz_attempt_questions;
CREATE TRIGGER dq_quiz_answers_immutable_after_submit
  BEFORE INSERT OR UPDATE OR DELETE ON dataquest.dq_quiz_attempt_questions
  FOR EACH ROW EXECUTE FUNCTION dataquest.prevent_submitted_quiz_answer_changes();
CREATE TABLE IF NOT EXISTS dataquest.dq_mentor_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  mentor_email TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dq_day_progress_updated_idx ON dataquest.dq_day_progress(updated_at DESC);

-- Project submission and mentor review workflow (migration 005).
CREATE TABLE IF NOT EXISTS dataquest.dq_mentor_learner_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mentor_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  learner_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dq_mentor_assignment_distinct_users CHECK (mentor_id <> learner_id),
  CONSTRAINT dq_mentor_assignment_unique UNIQUE (mentor_id, learner_id)
);
CREATE INDEX IF NOT EXISTS dq_mentor_assignments_learner_idx
  ON dataquest.dq_mentor_learner_assignments (learner_id, mentor_id);
CREATE TABLE IF NOT EXISTS dataquest.dq_project_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  project_day INTEGER NOT NULL CHECK (project_day BETWEEN 1 AND 90),
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','changes_requested','approved','rejected')),
  current_version INTEGER NOT NULL DEFAULT 1 CHECK (current_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dq_project_submission_per_learner UNIQUE (learner_id, project_day)
);
CREATE INDEX IF NOT EXISTS dq_project_submissions_status_updated_idx
  ON dataquest.dq_project_submissions (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS dq_project_submissions_learner_updated_idx
  ON dataquest.dq_project_submissions (learner_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS dataquest.dq_project_submission_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES dataquest.dq_project_submissions(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  description TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 10000),
  github_url TEXT NOT NULL CHECK (github_url ~ '^https://github\.com/[^/?#]+/[^/?#]+$'),
  demo_url TEXT CHECK (demo_url IS NULL OR (length(demo_url) <= 2048 AND demo_url ~ '^https://[^[:space:]]+$')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dq_project_submission_version_unique UNIQUE (submission_id, version_number),
  CONSTRAINT dq_project_submission_version_id_unique UNIQUE (submission_id, id)
);
CREATE INDEX IF NOT EXISTS dq_project_submission_versions_submitted_idx
  ON dataquest.dq_project_submission_versions (submission_id, submitted_at DESC);
ALTER TABLE dataquest.dq_project_submissions
  ADD CONSTRAINT dq_project_submission_current_version_fk
  FOREIGN KEY (id, current_version)
  REFERENCES dataquest.dq_project_submission_versions (submission_id, version_number)
  DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE IF NOT EXISTS dataquest.dq_project_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES dataquest.dq_project_submissions(id) ON DELETE CASCADE,
  submission_version_id UUID NOT NULL,
  mentor_id UUID NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('approved','changes_requested','rejected')),
  comments TEXT NOT NULL CHECK (length(comments) BETWEEN 1 AND 5000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dq_project_review_version_submission_fk FOREIGN KEY (submission_id, submission_version_id)
    REFERENCES dataquest.dq_project_submission_versions (submission_id, id) ON DELETE CASCADE,
  CONSTRAINT dq_project_reviews_mentor_id_restrict_fk FOREIGN KEY (mentor_id)
    REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS dq_project_reviews_submission_history_idx
  ON dataquest.dq_project_reviews (submission_id, created_at DESC);
CREATE INDEX IF NOT EXISTS dq_project_reviews_mentor_idx
  ON dataquest.dq_project_reviews (mentor_id, created_at DESC);

CREATE OR REPLACE FUNCTION dataquest.enforce_project_assignment_roles()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM dataquest.dq_learners WHERE id=NEW.mentor_id AND role='mentor')
     OR NOT EXISTS (SELECT 1 FROM dataquest.dq_learners WHERE id=NEW.learner_id AND role='student' AND account_status='active') THEN
    RAISE EXCEPTION 'Project assignments require a mentor and a student';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_mentor_assignment_roles ON dataquest.dq_mentor_learner_assignments;
CREATE TRIGGER dq_mentor_assignment_roles BEFORE INSERT OR UPDATE OF mentor_id, learner_id
  ON dataquest.dq_mentor_learner_assignments FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_project_assignment_roles();

CREATE OR REPLACE FUNCTION dataquest.enforce_project_review_authorization()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE submission_learner UUID;
BEGIN
  SELECT learner_id INTO submission_learner FROM dataquest.dq_project_submissions WHERE id=NEW.submission_id;
  IF NOT EXISTS (SELECT 1 FROM dataquest.dq_mentor_learner_assignments a
    JOIN dataquest.dq_learners m ON m.id=a.mentor_id AND m.role='mentor'
    JOIN dataquest.dq_learners l ON l.id=a.learner_id AND l.role='student' AND l.account_status='active'
    WHERE a.mentor_id=NEW.mentor_id AND a.learner_id=submission_learner) THEN
    RAISE EXCEPTION 'Mentor is not assigned to this learner';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_project_review_assignment_guard ON dataquest.dq_project_reviews;
CREATE TRIGGER dq_project_review_assignment_guard BEFORE INSERT OR UPDATE OF submission_id, submission_version_id, mentor_id
  ON dataquest.dq_project_reviews FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_project_review_authorization();

CREATE OR REPLACE FUNCTION dataquest.enforce_project_current_version()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.current_version <> OLD.current_version AND NEW.current_version <> OLD.current_version + 1 THEN
    RAISE EXCEPTION 'Project version must advance one version at a time';
  END IF;
  IF NEW.current_version > OLD.current_version AND OLD.status <> 'changes_requested' THEN
    RAISE EXCEPTION 'Project resubmission requires changes to be requested';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_project_submission_version_guard ON dataquest.dq_project_submissions;
CREATE TRIGGER dq_project_submission_version_guard BEFORE UPDATE OF current_version
  ON dataquest.dq_project_submissions FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_project_current_version();

-- Messaging: conversations are anchored to existing mentor/learner assignments.
BEGIN;
LOCK TABLE dataquest.dq_mentor_learner_assignments IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE IF NOT EXISTS dataquest.dq_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id UUID NOT NULL UNIQUE REFERENCES dataquest.dq_mentor_learner_assignments(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_at TIMESTAMPTZ
);
INSERT INTO dataquest.dq_conversations (assignment_id)
SELECT id FROM dataquest.dq_mentor_learner_assignments ON CONFLICT (assignment_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS dataquest.dq_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES dataquest.dq_conversations(id) ON DELETE RESTRICT,
  sender_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT,
  recipient_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('student','mentor')),
  client_message_id UUID NOT NULL,
  content TEXT NOT NULL CHECK (length(btrim(content)) BETWEEN 1 AND 4000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ,
  CONSTRAINT dq_message_sender_recipient_distinct CHECK (sender_id <> recipient_id),
  CONSTRAINT dq_message_read_timestamp_valid CHECK (read_at IS NULL OR read_at >= created_at),
  CONSTRAINT dq_message_idempotency_unique UNIQUE (conversation_id,sender_id,client_message_id)
);
CREATE INDEX IF NOT EXISTS dq_messages_conversation_history_idx ON dataquest.dq_messages (conversation_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS dq_messages_recipient_unread_idx ON dataquest.dq_messages (recipient_id,conversation_id,created_at DESC) WHERE read_at IS NULL;

CREATE OR REPLACE FUNCTION dataquest.create_assignment_conversation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO dataquest.dq_conversations (assignment_id) VALUES (NEW.id) ON CONFLICT (assignment_id) DO NOTHING;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_assignment_create_conversation ON dataquest.dq_mentor_learner_assignments;
CREATE TRIGGER dq_assignment_create_conversation AFTER INSERT ON dataquest.dq_mentor_learner_assignments
  FOR EACH ROW EXECUTE FUNCTION dataquest.create_assignment_conversation();

CREATE OR REPLACE FUNCTION dataquest.enforce_message_assignment_participants()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE assignment_mentor UUID; assignment_learner UUID; actual_mentor_role TEXT; actual_learner_role TEXT;
BEGIN
  SELECT a.mentor_id,a.learner_id,m.role,l.role INTO assignment_mentor,assignment_learner,actual_mentor_role,actual_learner_role
  FROM dataquest.dq_conversations c JOIN dataquest.dq_mentor_learner_assignments a ON a.id=c.assignment_id
  JOIN dataquest.dq_learners m ON m.id=a.mentor_id JOIN dataquest.dq_learners l ON l.id=a.learner_id WHERE c.id=NEW.conversation_id;
  IF NOT FOUND OR actual_mentor_role <> 'mentor' OR actual_learner_role <> 'student'
    OR NOT ((NEW.sender_id=assignment_mentor AND NEW.sender_role='mentor' AND NEW.recipient_id=assignment_learner)
         OR (NEW.sender_id=assignment_learner AND NEW.sender_role='student' AND NEW.recipient_id=assignment_mentor)) THEN
    RAISE EXCEPTION 'Message participants must belong to the assigned conversation';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_message_assignment_participants ON dataquest.dq_messages;
CREATE TRIGGER dq_message_assignment_participants BEFORE INSERT ON dataquest.dq_messages
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_message_assignment_participants();

CREATE OR REPLACE FUNCTION dataquest.preserve_message_history()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Messages are retained'; END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
    OR NEW.sender_id IS DISTINCT FROM OLD.sender_id OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
    OR NEW.sender_role IS DISTINCT FROM OLD.sender_role OR NEW.client_message_id IS DISTINCT FROM OLD.client_message_id
    OR NEW.content IS DISTINCT FROM OLD.content OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Message history is immutable';
  END IF;
  IF OLD.read_at IS NOT NULL AND NEW.read_at IS DISTINCT FROM OLD.read_at THEN RAISE EXCEPTION 'Message read time cannot be changed'; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_message_history_guard ON dataquest.dq_messages;
CREATE TRIGGER dq_message_history_guard BEFORE UPDATE OR DELETE ON dataquest.dq_messages
  FOR EACH ROW EXECUTE FUNCTION dataquest.preserve_message_history();
COMMIT;

-- Mentor scheduling (migration 008).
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



-- Stage 10A organization tenancy foundation (migration 009).
BEGIN;

-- Stage 10A: additive tenant foundation only. Existing accounts and records are
-- intentionally left unmapped until an authoritative organization mapping exists.
CREATE TABLE IF NOT EXISTS dataquest.dq_organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  slug TEXT NOT NULL UNIQUE CHECK (
    slug = lower(slug) AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 100
  ),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_at TIMESTAMPTZ,
  approval_reference TEXT,
  CONSTRAINT dq_organizations_approval_metadata_valid CHECK (
    (status = 'approved' AND approved_at IS NOT NULL) OR
    (status = 'pending' AND approved_at IS NULL) OR
    status = 'suspended'
  )
);
CREATE INDEX IF NOT EXISTS dq_organizations_status_created_idx
  ON dataquest.dq_organizations (status, created_at DESC);

-- A released claim remains in history, but no longer reserves the domain.
-- The partial unique index serializes concurrent active claims in PostgreSQL.
CREATE TABLE IF NOT EXISTS dataquest.dq_organization_domains (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL
    REFERENCES dataquest.dq_organizations(id) ON DELETE RESTRICT,
  normalized_domain TEXT NOT NULL CHECK (
    normalized_domain = lower(normalized_domain) AND
    length(normalized_domain) BETWEEN 4 AND 253 AND
    normalized_domain ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?([.][a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$' AND
    normalized_domain !~ '^[0-9]+[.][0-9]+[.][0-9]+[.][0-9]+$'
  ),
  claim_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (claim_status IN ('pending', 'verified', 'reverification_required', 'released')),
  challenge_hash TEXT,
  challenge_expires_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ,
  last_reverified_at TIMESTAMPTZ,
  reverification_due_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dq_organization_domain_challenge_hash_valid CHECK (
    challenge_hash IS NULL OR challenge_hash ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT dq_organization_domain_lifecycle_valid CHECK (
    (claim_status IN ('pending', 'reverification_required') AND
      challenge_hash IS NOT NULL AND challenge_expires_at IS NOT NULL) OR
    (claim_status IN ('verified', 'released') AND
      challenge_hash IS NULL AND challenge_expires_at IS NULL)
  ) AND (claim_status <> 'verified' OR
    (verified_at IS NOT NULL AND last_verified_at IS NOT NULL)),
  CONSTRAINT dq_organization_domain_verification_metadata_valid CHECK (
    (verified_at IS NULL AND last_verified_at IS NULL AND last_reverified_at IS NULL) OR
    (verified_at IS NOT NULL AND last_verified_at IS NOT NULL AND last_verified_at >= verified_at AND
      (last_reverified_at IS NULL OR last_reverified_at >= verified_at))
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS dq_organization_domains_active_claim_unique
  ON dataquest.dq_organization_domains (normalized_domain)
  WHERE claim_status <> 'released';
CREATE INDEX IF NOT EXISTS dq_organization_domains_org_status_idx
  ON dataquest.dq_organization_domains (organization_id, claim_status);
CREATE INDEX IF NOT EXISTS dq_organization_domains_reverification_due_idx
  ON dataquest.dq_organization_domains (reverification_due_at)
  WHERE claim_status = 'verified' AND reverification_due_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS dataquest.dq_organization_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL
    REFERENCES dataquest.dq_organizations(id) ON DELETE RESTRICT,
  learner_id UUID NOT NULL
    REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT,
  role TEXT NOT NULL CHECK (role IN ('student', 'mentor')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'revoked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  activated_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  CONSTRAINT dq_organization_membership_unique UNIQUE (organization_id, learner_id),
  CONSTRAINT dq_organization_membership_id_org_learner_unique
    UNIQUE (id, organization_id, learner_id),
  CONSTRAINT dq_organization_membership_lifecycle_valid CHECK (
    (status = 'pending' AND activated_at IS NULL AND revoked_at IS NULL) OR
    (status = 'active' AND activated_at IS NOT NULL AND revoked_at IS NULL) OR
    (status = 'revoked' AND revoked_at IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS dq_organization_memberships_learner_status_idx
  ON dataquest.dq_organization_memberships (learner_id, status, organization_id);
CREATE INDEX IF NOT EXISTS dq_organization_memberships_org_role_status_idx
  ON dataquest.dq_organization_memberships (organization_id, role, status, learner_id);

-- Nullable assignment references prepare a composite same-organization link.
-- Existing assignments remain NULL and retain their current behavior. No
-- existing assignment or learner is backfilled or made tenant-visible here.
ALTER TABLE dataquest.dq_mentor_learner_assignments
  ADD COLUMN IF NOT EXISTS organization_id UUID,
  ADD COLUMN IF NOT EXISTS mentor_membership_id UUID,
  ADD COLUMN IF NOT EXISTS learner_membership_id UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'dataquest.dq_mentor_learner_assignments'::regclass
      AND conname = 'dq_mentor_assignment_membership_fields_together'
  ) THEN
    ALTER TABLE dataquest.dq_mentor_learner_assignments
      ADD CONSTRAINT dq_mentor_assignment_membership_fields_together CHECK (
        (organization_id IS NULL AND mentor_membership_id IS NULL AND learner_membership_id IS NULL) OR
        (organization_id IS NOT NULL AND mentor_membership_id IS NOT NULL AND learner_membership_id IS NOT NULL)
      );
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'dataquest.dq_mentor_learner_assignments'::regclass
      AND conname = 'dq_mentor_assignment_mentor_membership_fk'
  ) THEN
    ALTER TABLE dataquest.dq_mentor_learner_assignments
      ADD CONSTRAINT dq_mentor_assignment_mentor_membership_fk
      FOREIGN KEY (mentor_membership_id, organization_id, mentor_id)
      REFERENCES dataquest.dq_organization_memberships (id, organization_id, learner_id)
      ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'dataquest.dq_mentor_learner_assignments'::regclass
      AND conname = 'dq_mentor_assignment_learner_membership_fk'
  ) THEN
    ALTER TABLE dataquest.dq_mentor_learner_assignments
      ADD CONSTRAINT dq_mentor_assignment_learner_membership_fk
      FOREIGN KEY (learner_membership_id, organization_id, learner_id)
      REFERENCES dataquest.dq_organization_memberships (id, organization_id, learner_id)
      ON DELETE RESTRICT;
  END IF;
END;
$$;

COMMIT;

-- Stage 10D organization registration attribution (migration 010).
BEGIN;

-- Existing organizations remain unmapped. New registration requests record the
-- authenticated account that submitted them; this does not grant membership or
-- ownership and is not an approval authorization.
ALTER TABLE dataquest.dq_organizations
  ADD COLUMN IF NOT EXISTS registrant_learner_id UUID
    REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS dq_organizations_registrant_created_idx
  ON dataquest.dq_organizations (registrant_learner_id, created_at DESC)
  WHERE registrant_learner_id IS NOT NULL;

COMMIT;
-- Stage 10H active membership session foundation (migration 011).
BEGIN;

-- The composite key lets an authentication session select only a membership
-- owned by that same account. Legacy sessions keep this column NULL.
CREATE UNIQUE INDEX IF NOT EXISTS dq_organization_membership_id_learner_idx
  ON dataquest.dq_organization_memberships (id, learner_id);

ALTER TABLE dataquest.dq_auth_sessions
  ADD COLUMN IF NOT EXISTS active_membership_id UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'dataquest.dq_auth_sessions'::regclass
      AND conname = 'dq_auth_sessions_active_membership_owner_fk'
  ) THEN
    ALTER TABLE dataquest.dq_auth_sessions
      ADD CONSTRAINT dq_auth_sessions_active_membership_owner_fk
      FOREIGN KEY (active_membership_id, learner_id)
      REFERENCES dataquest.dq_organization_memberships (id, learner_id)
      ON DELETE RESTRICT;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS dq_auth_sessions_active_membership_idx
  ON dataquest.dq_auth_sessions (active_membership_id)
  WHERE active_membership_id IS NOT NULL;

COMMIT;
-- Stage 10I tenant-safe assignments (migration 012).
BEGIN;

-- Install the replacement uniqueness rules before removing the old global rule.
-- The old constraint continues protecting writes until the transaction commits.
CREATE UNIQUE INDEX IF NOT EXISTS dq_mentor_assignments_legacy_pair_unique
  ON dataquest.dq_mentor_learner_assignments (mentor_id, learner_id)
  WHERE organization_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS dq_mentor_assignments_tenant_pair_unique
  ON dataquest.dq_mentor_learner_assignments (organization_id, mentor_id, learner_id)
  WHERE organization_id IS NOT NULL;

ALTER TABLE dataquest.dq_mentor_learner_assignments
  DROP CONSTRAINT IF EXISTS dq_mentor_assignment_unique;

-- The scheduling FK depends on this identity key; retain it unchanged.
CREATE UNIQUE INDEX IF NOT EXISTS dq_mentor_assignment_identity_unique
  ON dataquest.dq_mentor_learner_assignments (id, mentor_id, learner_id);

CREATE OR REPLACE FUNCTION dataquest.enforce_project_assignment_roles()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Tenant-scoped assignments use membership roles, checked by the next guard.
  IF NEW.organization_id IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.mentor_membership_id IS NOT NULL OR NEW.learner_membership_id IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Legacy assignments cannot contain tenant membership references';
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM dataquest.dq_learners
       WHERE id = NEW.mentor_id AND role = 'mentor'
     ) OR NOT EXISTS (
       SELECT 1 FROM dataquest.dq_learners
       WHERE id = NEW.learner_id AND role = 'student' AND account_status = 'active'
     ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Legacy assignments require an active mentor and student';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS dq_mentor_assignment_roles ON dataquest.dq_mentor_learner_assignments;
CREATE TRIGGER dq_mentor_assignment_roles
  BEFORE INSERT OR UPDATE OF mentor_id, learner_id, organization_id, mentor_membership_id, learner_membership_id
  ON dataquest.dq_mentor_learner_assignments
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_project_assignment_roles();

CREATE OR REPLACE FUNCTION dataquest.enforce_tenant_assignment_memberships()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  organization_status TEXT;
  mentor_membership_role TEXT;
  mentor_membership_status TEXT;
  learner_membership_role TEXT;
  learner_membership_status TEXT;
  mentor_account_status TEXT;
  learner_account_status TEXT;
BEGIN
  IF NEW.organization_id IS NULL THEN
    IF NEW.mentor_membership_id IS NOT NULL OR NEW.learner_membership_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Tenant assignment references must be provided together';
    END IF;
    RETURN NEW;
  END IF;

  SELECT o.status, mm.role, mm.status, lm.role, lm.status,
         mentor_account.account_status, learner_account.account_status
    INTO organization_status, mentor_membership_role, mentor_membership_status,
         learner_membership_role, learner_membership_status,
         mentor_account_status, learner_account_status
  FROM dataquest.dq_organizations o
  JOIN dataquest.dq_organization_memberships mm
    ON mm.id = NEW.mentor_membership_id
   AND mm.organization_id = NEW.organization_id
   AND mm.learner_id = NEW.mentor_id
  JOIN dataquest.dq_learners mentor_account ON mentor_account.id = mm.learner_id
  JOIN dataquest.dq_organization_memberships lm
    ON lm.id = NEW.learner_membership_id
   AND lm.organization_id = NEW.organization_id
   AND lm.learner_id = NEW.learner_id
  JOIN dataquest.dq_learners learner_account ON learner_account.id = lm.learner_id
  WHERE o.id = NEW.organization_id
  FOR SHARE OF o, mm, lm, mentor_account, learner_account;

  IF NOT FOUND OR organization_status IS DISTINCT FROM 'approved'
     OR mentor_membership_role IS DISTINCT FROM 'mentor'
     OR mentor_membership_status IS DISTINCT FROM 'active'
     OR learner_membership_role IS DISTINCT FROM 'student'
     OR learner_membership_status IS DISTINCT FROM 'active'
     OR mentor_account_status IS DISTINCT FROM 'active'
     OR learner_account_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Assignment requires active same-organization mentor and learner memberships';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS dq_tenant_assignment_membership_guard ON dataquest.dq_mentor_learner_assignments;
CREATE TRIGGER dq_tenant_assignment_membership_guard
  BEFORE INSERT OR UPDATE
  ON dataquest.dq_mentor_learner_assignments
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_tenant_assignment_memberships();

-- Assignment identity is referenced by conversations and scheduling history.
-- Preserve those records by requiring a replacement assignment instead of
-- retargeting or retroactively tenant-mapping an existing assignment.
CREATE OR REPLACE FUNCTION dataquest.prevent_assignment_identity_rewrite()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.organization_id IS NULL AND NEW.organization_id IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Legacy assignments cannot be tenant-mapped in place';
  END IF;
  IF OLD.organization_id IS NOT NULL AND (
       NEW.organization_id IS DISTINCT FROM OLD.organization_id OR
       NEW.mentor_id IS DISTINCT FROM OLD.mentor_id OR
       NEW.learner_id IS DISTINCT FROM OLD.learner_id OR
       NEW.mentor_membership_id IS DISTINCT FROM OLD.mentor_membership_id OR
       NEW.learner_membership_id IS DISTINCT FROM OLD.learner_membership_id
     ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Tenant assignment identity is immutable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS dq_assignment_identity_immutable ON dataquest.dq_mentor_learner_assignments;
CREATE TRIGGER dq_assignment_identity_immutable
  BEFORE UPDATE OF mentor_id, learner_id, organization_id, mentor_membership_id, learner_membership_id
  ON dataquest.dq_mentor_learner_assignments
  FOR EACH ROW EXECUTE FUNCTION dataquest.prevent_assignment_identity_rewrite();

COMMIT;
-- Stage 10K tenant-aware progress and XP (migration 013).
BEGIN;

ALTER TABLE dataquest.dq_day_progress
  ADD COLUMN IF NOT EXISTS organization_id UUID,
  ADD COLUMN IF NOT EXISTS learner_membership_id UUID;
ALTER TABLE dataquest.dq_xp_awards
  ADD COLUMN IF NOT EXISTS organization_id UUID,
  ADD COLUMN IF NOT EXISTS learner_membership_id UUID;

ALTER TABLE dataquest.dq_day_progress
  ADD CONSTRAINT dq_day_progress_tenant_fields_together CHECK (
    (organization_id IS NULL AND learner_membership_id IS NULL) OR
    (organization_id IS NOT NULL AND learner_membership_id IS NOT NULL)
  );
ALTER TABLE dataquest.dq_day_progress
  ADD CONSTRAINT dq_day_progress_membership_owner_fk
  FOREIGN KEY (learner_membership_id, organization_id, learner_id)
  REFERENCES dataquest.dq_organization_memberships (id, organization_id, learner_id)
  ON DELETE RESTRICT;

ALTER TABLE dataquest.dq_xp_awards
  ADD CONSTRAINT dq_xp_awards_tenant_fields_together CHECK (
    (organization_id IS NULL AND learner_membership_id IS NULL) OR
    (organization_id IS NOT NULL AND learner_membership_id IS NOT NULL)
  );
ALTER TABLE dataquest.dq_xp_awards
  ADD CONSTRAINT dq_xp_awards_membership_owner_fk
  FOREIGN KEY (learner_membership_id, organization_id, learner_id)
  REFERENCES dataquest.dq_organization_memberships (id, organization_id, learner_id)
  ON DELETE RESTRICT;

-- Preserve the legacy per-account/day key while permitting independent
-- organization progress and XP for an account with multiple memberships.
CREATE UNIQUE INDEX IF NOT EXISTS dq_day_progress_legacy_learner_day_unique
  ON dataquest.dq_day_progress (learner_id, day_number)
  WHERE organization_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS dq_day_progress_tenant_membership_day_unique
  ON dataquest.dq_day_progress (organization_id, learner_membership_id, day_number)
  WHERE organization_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS dq_xp_awards_legacy_learner_day_unique
  ON dataquest.dq_xp_awards (learner_id, day_number)
  WHERE organization_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS dq_xp_awards_tenant_membership_day_unique
  ON dataquest.dq_xp_awards (organization_id, learner_membership_id, day_number)
  WHERE organization_id IS NOT NULL;

ALTER TABLE dataquest.dq_day_progress
  DROP CONSTRAINT IF EXISTS dq_day_progress_learner_id_day_number_key;
ALTER TABLE dataquest.dq_day_progress
  DROP CONSTRAINT IF EXISTS dq_day_progress_learner_id_day_number_unique;
ALTER TABLE dataquest.dq_xp_awards
  DROP CONSTRAINT IF EXISTS dq_xp_awards_learner_day_unique;

CREATE INDEX IF NOT EXISTS dq_day_progress_tenant_member_day_idx
  ON dataquest.dq_day_progress (organization_id, learner_membership_id, day_number)
  WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dq_xp_awards_tenant_member_awarded_idx
  ON dataquest.dq_xp_awards (organization_id, learner_membership_id, awarded_at DESC)
  WHERE organization_id IS NOT NULL;

CREATE OR REPLACE FUNCTION dataquest.enforce_tenant_day_progress()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  actual_role TEXT;
  membership_status TEXT;
  organization_status TEXT;
  account_status TEXT;
BEGIN
  IF NEW.organization_id IS NULL THEN
    IF NEW.learner_membership_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Progress tenant references must be provided together';
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.organization_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Tenant progress ownership is immutable';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND (
    OLD.organization_id IS NULL OR
    NEW.organization_id IS DISTINCT FROM OLD.organization_id OR
    NEW.learner_membership_id IS DISTINCT FROM OLD.learner_membership_id OR
    NEW.learner_id IS DISTINCT FROM OLD.learner_id OR
    NEW.day_number IS DISTINCT FROM OLD.day_number
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Progress ownership is immutable';
  END IF;

  SELECT m.role, m.status, o.status, l.account_status
    INTO actual_role, membership_status, organization_status, account_status
  FROM dataquest.dq_organization_memberships m
  JOIN dataquest.dq_organizations o ON o.id = m.organization_id
  JOIN dataquest.dq_learners l ON l.id = m.learner_id
  WHERE m.id = NEW.learner_membership_id
    AND m.organization_id = NEW.organization_id
    AND m.learner_id = NEW.learner_id
  FOR SHARE OF m, o, l;

  IF NOT FOUND OR actual_role IS DISTINCT FROM 'student'
     OR membership_status IS DISTINCT FROM 'active'
     OR organization_status IS DISTINCT FROM 'approved'
     OR account_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Progress requires an active learner membership in an approved organization';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_tenant_day_progress_guard ON dataquest.dq_day_progress;
CREATE TRIGGER dq_tenant_day_progress_guard
  BEFORE INSERT OR UPDATE ON dataquest.dq_day_progress
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_tenant_day_progress();

CREATE OR REPLACE FUNCTION dataquest.enforce_tenant_xp_award()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  actual_role TEXT;
  membership_status TEXT;
  organization_status TEXT;
  account_status TEXT;
BEGIN
  IF NEW.organization_id IS NULL THEN
    IF NEW.learner_membership_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'XP tenant references must be provided together';
    END IF;
    RETURN NEW;
  END IF;

  SELECT m.role, m.status, o.status, l.account_status
    INTO actual_role, membership_status, organization_status, account_status
  FROM dataquest.dq_organization_memberships m
  JOIN dataquest.dq_organizations o ON o.id = m.organization_id
  JOIN dataquest.dq_learners l ON l.id = m.learner_id
  WHERE m.id = NEW.learner_membership_id
    AND m.organization_id = NEW.organization_id
    AND m.learner_id = NEW.learner_id
  FOR SHARE OF m, o, l;

  IF NOT FOUND OR actual_role IS DISTINCT FROM 'student'
     OR membership_status IS DISTINCT FROM 'active'
     OR organization_status IS DISTINCT FROM 'approved'
     OR account_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'XP award requires an active learner membership in an approved organization';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_tenant_xp_award_guard ON dataquest.dq_xp_awards;
CREATE TRIGGER dq_tenant_xp_award_guard
  BEFORE INSERT ON dataquest.dq_xp_awards
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_tenant_xp_award();

CREATE OR REPLACE FUNCTION dataquest.prevent_xp_award_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Preserve the existing learner FK's legitimate account-deletion cascade.
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Verified XP awards are append-only';
END;
$$;
DROP TRIGGER IF EXISTS dq_xp_awards_append_only ON dataquest.dq_xp_awards;
CREATE TRIGGER dq_xp_awards_append_only
  BEFORE UPDATE OR DELETE ON dataquest.dq_xp_awards
  FOR EACH ROW EXECUTE FUNCTION dataquest.prevent_xp_award_mutation();

COMMIT;

-- Stage 10L tenant-aware quiz attempt storage (migration 014).
BEGIN;

ALTER TABLE dataquest.dq_quiz_attempts
  ADD COLUMN IF NOT EXISTS organization_id UUID,
  ADD COLUMN IF NOT EXISTS learner_membership_id UUID;
ALTER TABLE dataquest.dq_quiz_attempt_questions
  ADD COLUMN IF NOT EXISTS organization_id UUID,
  ADD COLUMN IF NOT EXISTS learner_membership_id UUID;

ALTER TABLE dataquest.dq_quiz_attempts
  ADD CONSTRAINT dq_quiz_attempt_tenant_fields_together CHECK (
    (organization_id IS NULL AND learner_membership_id IS NULL) OR
    (organization_id IS NOT NULL AND learner_membership_id IS NOT NULL)
  ),
  ADD CONSTRAINT dq_quiz_attempt_membership_owner_fk
    FOREIGN KEY (learner_membership_id, organization_id, learner_id)
    REFERENCES dataquest.dq_organization_memberships (id, organization_id, learner_id)
    ON DELETE RESTRICT;

ALTER TABLE dataquest.dq_quiz_attempt_questions
  ADD CONSTRAINT dq_quiz_answer_tenant_fields_together CHECK (
    (organization_id IS NULL AND learner_membership_id IS NULL) OR
    (organization_id IS NOT NULL AND learner_membership_id IS NOT NULL)
  );

CREATE UNIQUE INDEX IF NOT EXISTS dq_quiz_attempts_tenant_identity_unique
  ON dataquest.dq_quiz_attempts (id, organization_id, learner_membership_id);
ALTER TABLE dataquest.dq_quiz_attempt_questions
  ADD CONSTRAINT dq_quiz_answer_attempt_tenant_fk
  FOREIGN KEY (attempt_id, organization_id, learner_membership_id)
  REFERENCES dataquest.dq_quiz_attempts (id, organization_id, learner_membership_id)
  ON DELETE CASCADE;

DROP INDEX IF EXISTS dataquest.dq_quiz_attempts_one_active_per_learner_day;
CREATE UNIQUE INDEX IF NOT EXISTS dq_quiz_attempts_one_active_legacy_per_learner_day
  ON dataquest.dq_quiz_attempts (learner_id, day_number)
  WHERE status = 'in_progress' AND organization_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS dq_quiz_attempts_one_active_tenant_per_membership_day
  ON dataquest.dq_quiz_attempts (organization_id, learner_membership_id, day_number)
  WHERE status = 'in_progress' AND organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dq_quiz_attempts_tenant_history_idx
  ON dataquest.dq_quiz_attempts (organization_id, learner_membership_id, day_number, started_at DESC)
  WHERE organization_id IS NOT NULL;

CREATE OR REPLACE FUNCTION dataquest.enforce_quiz_attempt_tenant_membership()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  actual_role TEXT;
  membership_status TEXT;
  organization_status TEXT;
  account_status TEXT;
BEGIN
  IF NEW.organization_id IS NULL THEN
    IF NEW.learner_membership_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Quiz tenant references must be provided together';
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.organization_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Quiz attempt ownership is immutable';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND (
    OLD.organization_id IS NULL OR
    NEW.organization_id IS DISTINCT FROM OLD.organization_id OR
    NEW.learner_membership_id IS DISTINCT FROM OLD.learner_membership_id OR
    NEW.learner_id IS DISTINCT FROM OLD.learner_id OR
    NEW.day_number IS DISTINCT FROM OLD.day_number
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Quiz attempt ownership is immutable';
  END IF;

  SELECT m.role, m.status, o.status, l.account_status
    INTO actual_role, membership_status, organization_status, account_status
  FROM dataquest.dq_organization_memberships m
  JOIN dataquest.dq_organizations o ON o.id = m.organization_id
  JOIN dataquest.dq_learners l ON l.id = m.learner_id
  WHERE m.id = NEW.learner_membership_id
    AND m.organization_id = NEW.organization_id
    AND m.learner_id = NEW.learner_id
  FOR SHARE OF m, o, l;

  IF NOT FOUND OR actual_role IS DISTINCT FROM 'student'
     OR membership_status IS DISTINCT FROM 'active'
     OR organization_status IS DISTINCT FROM 'approved'
     OR account_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Quiz attempt requires an active learner membership in an approved organization';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_quiz_attempt_tenant_guard ON dataquest.dq_quiz_attempts;
CREATE TRIGGER dq_quiz_attempt_tenant_guard
  BEFORE INSERT OR UPDATE ON dataquest.dq_quiz_attempts
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_quiz_attempt_tenant_membership();

CREATE OR REPLACE FUNCTION dataquest.prevent_submitted_quiz_answer_changes()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_status TEXT;
  target_attempt UUID;
BEGIN
  IF TG_OP = 'UPDATE' AND (
    NEW.attempt_id IS DISTINCT FROM OLD.attempt_id OR
    NEW.question_id IS DISTINCT FROM OLD.question_id OR
    NEW.correct_option_index IS DISTINCT FROM OLD.correct_option_index OR
    NEW.option_order IS DISTINCT FROM OLD.option_order OR
    NEW.organization_id IS DISTINCT FROM OLD.organization_id OR
    NEW.learner_membership_id IS DISTINCT FROM OLD.learner_membership_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Quiz question identity and answer key are immutable';
  END IF;

  target_attempt := CASE WHEN TG_OP = 'INSERT' THEN NEW.attempt_id ELSE OLD.attempt_id END;
  SELECT status INTO parent_status FROM dataquest.dq_quiz_attempts WHERE id = target_attempt;
  IF TG_OP = 'DELETE' THEN
    IF parent_status = 'submitted' AND pg_trigger_depth() <= 1 THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Submitted quiz answers cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;
  IF parent_status = 'submitted' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Submitted quiz answers are immutable';
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;



-- Stage 10M tenant-aware projects and mentor reviews (migration 015).
BEGIN;

-- Nullable tenant ownership keeps historical submissions and reviews in the
-- legacy namespace. New tenant rows must carry complete membership identity.
ALTER TABLE dataquest.dq_project_submissions
  ADD COLUMN IF NOT EXISTS organization_id UUID,
  ADD COLUMN IF NOT EXISTS learner_membership_id UUID;
ALTER TABLE dataquest.dq_project_submission_versions
  ADD COLUMN IF NOT EXISTS organization_id UUID,
  ADD COLUMN IF NOT EXISTS learner_membership_id UUID,
  ADD COLUMN IF NOT EXISTS learner_id UUID;
ALTER TABLE dataquest.dq_project_reviews
  ADD COLUMN IF NOT EXISTS organization_id UUID,
  ADD COLUMN IF NOT EXISTS learner_membership_id UUID,
  ADD COLUMN IF NOT EXISTS learner_id UUID,
  ADD COLUMN IF NOT EXISTS mentor_membership_id UUID,
  ADD COLUMN IF NOT EXISTS assignment_id UUID;

ALTER TABLE dataquest.dq_project_submissions
  ADD CONSTRAINT dq_project_submission_tenant_fields_together CHECK (
    (organization_id IS NULL AND learner_membership_id IS NULL) OR
    (organization_id IS NOT NULL AND learner_membership_id IS NOT NULL)
  ),
  ADD CONSTRAINT dq_project_submission_learner_membership_fk
    FOREIGN KEY (learner_membership_id, organization_id, learner_id)
    REFERENCES dataquest.dq_organization_memberships (id, organization_id, learner_id)
    ON DELETE RESTRICT;

ALTER TABLE dataquest.dq_project_submission_versions
  ADD CONSTRAINT dq_project_version_tenant_fields_together CHECK (
    (organization_id IS NULL AND learner_membership_id IS NULL AND learner_id IS NULL) OR
    (organization_id IS NOT NULL AND learner_membership_id IS NOT NULL AND learner_id IS NOT NULL)
  );

ALTER TABLE dataquest.dq_project_reviews
  ADD CONSTRAINT dq_project_review_tenant_fields_together CHECK (
    (organization_id IS NULL AND learner_membership_id IS NULL AND learner_id IS NULL AND
      mentor_membership_id IS NULL AND assignment_id IS NULL) OR
    (organization_id IS NOT NULL AND learner_membership_id IS NOT NULL AND learner_id IS NOT NULL AND
      mentor_membership_id IS NOT NULL AND assignment_id IS NOT NULL)
  ),
  ADD CONSTRAINT dq_project_review_mentor_membership_fk
    FOREIGN KEY (mentor_membership_id, organization_id, mentor_id)
    REFERENCES dataquest.dq_organization_memberships (id, organization_id, learner_id)
    ON DELETE RESTRICT;

-- Keep legacy uniqueness unchanged in effect, while allowing an account to
-- submit the same course project independently through multiple memberships.
ALTER TABLE dataquest.dq_project_submissions
  DROP CONSTRAINT IF EXISTS dq_project_submission_per_learner;
CREATE UNIQUE INDEX IF NOT EXISTS dq_project_submissions_legacy_learner_project_unique
  ON dataquest.dq_project_submissions (learner_id, project_day)
  WHERE organization_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS dq_project_submissions_tenant_member_project_unique
  ON dataquest.dq_project_submissions (organization_id, learner_membership_id, project_day)
  WHERE organization_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS dq_project_submission_tenant_identity_unique
  ON dataquest.dq_project_submissions (id, organization_id, learner_membership_id, learner_id);
CREATE UNIQUE INDEX IF NOT EXISTS dq_project_version_tenant_identity_unique
  ON dataquest.dq_project_submission_versions (submission_id, id, organization_id, learner_membership_id, learner_id);
CREATE UNIQUE INDEX IF NOT EXISTS dq_project_assignment_tenant_review_identity_unique
  ON dataquest.dq_mentor_learner_assignments
    (id, organization_id, mentor_membership_id, learner_membership_id, mentor_id, learner_id);

ALTER TABLE dataquest.dq_project_submission_versions
  ADD CONSTRAINT dq_project_version_submission_tenant_fk
    FOREIGN KEY (submission_id, organization_id, learner_membership_id, learner_id)
    REFERENCES dataquest.dq_project_submissions (id, organization_id, learner_membership_id, learner_id)
    ON DELETE CASCADE;

ALTER TABLE dataquest.dq_project_reviews
  ADD CONSTRAINT dq_project_review_submission_tenant_fk
    FOREIGN KEY (submission_id, organization_id, learner_membership_id, learner_id)
    REFERENCES dataquest.dq_project_submissions (id, organization_id, learner_membership_id, learner_id)
    ON DELETE CASCADE,
  ADD CONSTRAINT dq_project_review_version_tenant_fk
    FOREIGN KEY (submission_id, submission_version_id, organization_id, learner_membership_id, learner_id)
    REFERENCES dataquest.dq_project_submission_versions
      (submission_id, id, organization_id, learner_membership_id, learner_id)
    ON DELETE CASCADE,
  ADD CONSTRAINT dq_project_review_assignment_tenant_fk
    FOREIGN KEY (assignment_id, organization_id, mentor_membership_id, learner_membership_id, mentor_id, learner_id)
    REFERENCES dataquest.dq_mentor_learner_assignments
      (id, organization_id, mentor_membership_id, learner_membership_id, mentor_id, learner_id)
    ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS dq_project_submissions_tenant_history_idx
  ON dataquest.dq_project_submissions (organization_id, learner_membership_id, project_day, updated_at DESC)
  WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dq_project_versions_tenant_history_idx
  ON dataquest.dq_project_submission_versions (organization_id, learner_membership_id, submission_id, version_number DESC)
  WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dq_project_reviews_tenant_history_idx
  ON dataquest.dq_project_reviews (organization_id, learner_membership_id, submission_id, created_at DESC)
  WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dq_project_assignments_tenant_mentor_idx
  ON dataquest.dq_mentor_learner_assignments (organization_id, mentor_membership_id, learner_membership_id)
  WHERE organization_id IS NOT NULL;

CREATE OR REPLACE FUNCTION dataquest.enforce_project_submission_tenant_membership()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  membership_role TEXT;
  membership_status TEXT;
  organization_status TEXT;
  account_status TEXT;
BEGIN
  IF NEW.organization_id IS NULL THEN
    IF NEW.learner_membership_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Project tenant references must be provided together';
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.organization_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Project tenant ownership is immutable';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND (
    OLD.organization_id IS NULL OR
    NEW.organization_id IS DISTINCT FROM OLD.organization_id OR
    NEW.learner_membership_id IS DISTINCT FROM OLD.learner_membership_id OR
    NEW.learner_id IS DISTINCT FROM OLD.learner_id OR
    NEW.project_day IS DISTINCT FROM OLD.project_day
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Project tenant ownership is immutable';
  END IF;

  SELECT m.role, m.status, o.status, l.account_status
    INTO membership_role, membership_status, organization_status, account_status
  FROM dataquest.dq_organization_memberships m
  JOIN dataquest.dq_organizations o ON o.id=m.organization_id
  JOIN dataquest.dq_learners l ON l.id=m.learner_id
  WHERE m.id=NEW.learner_membership_id AND m.organization_id=NEW.organization_id
    AND m.learner_id=NEW.learner_id
  FOR SHARE OF m, o, l;
  IF NOT FOUND OR membership_role IS DISTINCT FROM 'student'
     OR membership_status IS DISTINCT FROM 'active' OR organization_status IS DISTINCT FROM 'approved'
     OR account_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Project submission requires an active student membership in an approved organization';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_project_submission_tenant_guard ON dataquest.dq_project_submissions;
CREATE TRIGGER dq_project_submission_tenant_guard
  BEFORE INSERT OR UPDATE ON dataquest.dq_project_submissions
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_project_submission_tenant_membership();

CREATE OR REPLACE FUNCTION dataquest.enforce_project_version_ownership()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_organization UUID;
  parent_membership UUID;
  parent_learner UUID;
BEGIN
  IF TG_OP = 'UPDATE' AND (
    NEW.submission_id IS DISTINCT FROM OLD.submission_id OR
    NEW.organization_id IS DISTINCT FROM OLD.organization_id OR
    NEW.learner_membership_id IS DISTINCT FROM OLD.learner_membership_id OR
    NEW.learner_id IS DISTINCT FROM OLD.learner_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Project version ownership is immutable';
  END IF;
  SELECT organization_id, learner_membership_id, learner_id
    INTO parent_organization, parent_membership, parent_learner
    FROM dataquest.dq_project_submissions WHERE id=NEW.submission_id FOR SHARE;
  IF NOT FOUND OR
     (parent_organization IS NULL AND (NEW.organization_id IS NOT NULL OR NEW.learner_membership_id IS NOT NULL OR NEW.learner_id IS NOT NULL)) OR
     (parent_organization IS NOT NULL AND (NEW.organization_id IS DISTINCT FROM parent_organization
       OR NEW.learner_membership_id IS DISTINCT FROM parent_membership OR NEW.learner_id IS DISTINCT FROM parent_learner)) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Project version must match its submission ownership';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_project_version_ownership_guard ON dataquest.dq_project_submission_versions;
CREATE TRIGGER dq_project_version_ownership_guard
  BEFORE INSERT OR UPDATE ON dataquest.dq_project_submission_versions
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_project_version_ownership();

CREATE OR REPLACE FUNCTION dataquest.enforce_project_review_authorization()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  submission_learner UUID;
  submission_organization UUID;
  submission_membership UUID;
  organization_status TEXT;
  mentor_role TEXT;
  mentor_status TEXT;
  learner_role TEXT;
  learner_status TEXT;
  mentor_account_status TEXT;
  learner_account_status TEXT;
BEGIN
  SELECT learner_id, organization_id, learner_membership_id
    INTO submission_learner, submission_organization, submission_membership
    FROM dataquest.dq_project_submissions WHERE id=NEW.submission_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'Project submission not found';
  END IF;

  IF NEW.organization_id IS NULL THEN
    IF NEW.learner_membership_id IS NOT NULL OR NEW.learner_id IS NOT NULL OR
       NEW.mentor_membership_id IS NOT NULL OR NEW.assignment_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Project review tenant references must be provided together';
    END IF;
    IF submission_organization IS NOT NULL OR submission_membership IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Review ownership must match the submission';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM dataquest.dq_mentor_learner_assignments a
      JOIN dataquest.dq_learners m ON m.id=a.mentor_id AND m.role='mentor'
      JOIN dataquest.dq_learners l ON l.id=a.learner_id AND l.role='student' AND l.account_status='active'
      WHERE a.mentor_id=NEW.mentor_id AND a.learner_id=submission_learner AND a.organization_id IS NULL
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Mentor is not assigned to this learner';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.organization_id IS DISTINCT FROM submission_organization OR
     NEW.learner_membership_id IS DISTINCT FROM submission_membership OR
     NEW.learner_id IS DISTINCT FROM submission_learner THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Review ownership must match the submission';
  END IF;

  SELECT o.status, mm.role, mm.status, lm.role, lm.status,
         ma.account_status, la.account_status
    INTO organization_status, mentor_role, mentor_status, learner_role, learner_status,
         mentor_account_status, learner_account_status
  FROM dataquest.dq_mentor_learner_assignments a
  JOIN dataquest.dq_organizations o ON o.id=a.organization_id
  JOIN dataquest.dq_organization_memberships mm ON mm.id=a.mentor_membership_id
    AND mm.organization_id=a.organization_id AND mm.learner_id=a.mentor_id
  JOIN dataquest.dq_organization_memberships lm ON lm.id=a.learner_membership_id
    AND lm.organization_id=a.organization_id AND lm.learner_id=a.learner_id
  JOIN dataquest.dq_learners ma ON ma.id=a.mentor_id
  JOIN dataquest.dq_learners la ON la.id=a.learner_id
  WHERE a.id=NEW.assignment_id AND a.organization_id=NEW.organization_id
    AND a.mentor_id=NEW.mentor_id AND a.learner_id=NEW.learner_id
    AND a.mentor_membership_id=NEW.mentor_membership_id
    AND a.learner_membership_id=NEW.learner_membership_id
    AND NEW.learner_id=submission_learner
  FOR SHARE OF a, o, mm, lm, ma, la;
  IF NOT FOUND OR organization_status IS DISTINCT FROM 'approved'
     OR mentor_role IS DISTINCT FROM 'mentor' OR mentor_status IS DISTINCT FROM 'active'
     OR learner_role IS DISTINCT FROM 'student' OR learner_status IS DISTINCT FROM 'active'
     OR mentor_account_status IS DISTINCT FROM 'active' OR learner_account_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Mentor is not assigned to this learner in the active organization';
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;



-- Stage 10N tenant-aware mentor dashboard and notes (migration 016).
BEGIN;

ALTER TABLE dataquest.dq_mentor_notes
  ADD COLUMN IF NOT EXISTS organization_id UUID,
  ADD COLUMN IF NOT EXISTS learner_membership_id UUID,
  ADD COLUMN IF NOT EXISTS mentor_membership_id UUID,
  ADD COLUMN IF NOT EXISTS mentor_id UUID,
  ADD COLUMN IF NOT EXISTS assignment_id UUID;

ALTER TABLE dataquest.dq_mentor_notes
  ADD CONSTRAINT dq_mentor_note_tenant_fields_together CHECK (
    (organization_id IS NULL AND learner_membership_id IS NULL AND mentor_membership_id IS NULL
      AND mentor_id IS NULL AND assignment_id IS NULL) OR
    (organization_id IS NOT NULL AND learner_membership_id IS NOT NULL AND mentor_membership_id IS NOT NULL
      AND mentor_id IS NOT NULL AND assignment_id IS NOT NULL)
  ),
  ADD CONSTRAINT dq_mentor_note_learner_membership_fk
    FOREIGN KEY (learner_membership_id, organization_id, learner_id)
    REFERENCES dataquest.dq_organization_memberships (id, organization_id, learner_id)
    ON DELETE RESTRICT,
  ADD CONSTRAINT dq_mentor_note_mentor_membership_fk
    FOREIGN KEY (mentor_membership_id, organization_id, mentor_id)
    REFERENCES dataquest.dq_organization_memberships (id, organization_id, learner_id)
    ON DELETE RESTRICT,
  ADD CONSTRAINT dq_mentor_note_assignment_fk
    FOREIGN KEY (assignment_id, organization_id, mentor_membership_id, learner_membership_id, mentor_id, learner_id)
    REFERENCES dataquest.dq_mentor_learner_assignments
      (id, organization_id, mentor_membership_id, learner_membership_id, mentor_id, learner_id)
    ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS dq_mentor_notes_tenant_mentor_history_idx
  ON dataquest.dq_mentor_notes (organization_id, mentor_membership_id, learner_membership_id, created_at DESC)
  WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dq_mentor_notes_tenant_learner_history_idx
  ON dataquest.dq_mentor_notes (organization_id, learner_membership_id, created_at DESC)
  WHERE organization_id IS NOT NULL;

CREATE OR REPLACE FUNCTION dataquest.enforce_tenant_mentor_note_assignment()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  organization_status TEXT;
  mentor_role TEXT;
  mentor_status TEXT;
  learner_role TEXT;
  learner_status TEXT;
  mentor_account_status TEXT;
  learner_account_status TEXT;
  expected_mentor_email TEXT;
BEGIN
  IF TG_OP = 'UPDATE' AND (
    (OLD.organization_id IS NULL AND NEW.organization_id IS NOT NULL) OR
    (OLD.organization_id IS NOT NULL AND (
      NEW.organization_id IS DISTINCT FROM OLD.organization_id OR
      NEW.learner_id IS DISTINCT FROM OLD.learner_id OR
      NEW.learner_membership_id IS DISTINCT FROM OLD.learner_membership_id OR
      NEW.mentor_id IS DISTINCT FROM OLD.mentor_id OR
      NEW.mentor_membership_id IS DISTINCT FROM OLD.mentor_membership_id OR
      NEW.assignment_id IS DISTINCT FROM OLD.assignment_id
    ))
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Mentor note ownership is immutable';
  END IF;
  IF NEW.organization_id IS NULL THEN
    IF NEW.learner_membership_id IS NOT NULL OR NEW.mentor_membership_id IS NOT NULL
       OR NEW.mentor_id IS NOT NULL OR NEW.assignment_id IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Mentor note tenant references must be provided together';
    END IF;
    RETURN NEW;
  END IF;

  SELECT o.status, mm.role, mm.status, lm.role, lm.status,
         mentor_account.account_status, learner_account.account_status, mentor_account.email
    INTO organization_status, mentor_role, mentor_status, learner_role, learner_status,
         mentor_account_status, learner_account_status, expected_mentor_email
  FROM dataquest.dq_mentor_learner_assignments a
  JOIN dataquest.dq_organizations o ON o.id=a.organization_id
  JOIN dataquest.dq_organization_memberships mm ON mm.id=a.mentor_membership_id
    AND mm.organization_id=a.organization_id AND mm.learner_id=a.mentor_id
  JOIN dataquest.dq_organization_memberships lm ON lm.id=a.learner_membership_id
    AND lm.organization_id=a.organization_id AND lm.learner_id=a.learner_id
  JOIN dataquest.dq_learners mentor_account ON mentor_account.id=a.mentor_id
  JOIN dataquest.dq_learners learner_account ON learner_account.id=a.learner_id
  WHERE a.id=NEW.assignment_id AND a.organization_id=NEW.organization_id
    AND a.mentor_id=NEW.mentor_id AND a.learner_id=NEW.learner_id
    AND a.mentor_membership_id=NEW.mentor_membership_id
    AND a.learner_membership_id=NEW.learner_membership_id
  FOR SHARE OF a, o, mm, lm, mentor_account, learner_account;

  IF NOT FOUND OR organization_status IS DISTINCT FROM 'approved'
     OR mentor_role IS DISTINCT FROM 'mentor' OR mentor_status IS DISTINCT FROM 'active'
     OR learner_role IS DISTINCT FROM 'student' OR learner_status IS DISTINCT FROM 'active'
     OR mentor_account_status IS DISTINCT FROM 'active' OR learner_account_status IS DISTINCT FROM 'active'
     OR lower(NEW.mentor_email) IS DISTINCT FROM lower(expected_mentor_email) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Mentor note requires an active assigned learner in the organization';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_tenant_mentor_note_assignment_guard ON dataquest.dq_mentor_notes;
CREATE TRIGGER dq_tenant_mentor_note_assignment_guard
  BEFORE INSERT OR UPDATE ON dataquest.dq_mentor_notes
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_tenant_mentor_note_assignment();

COMMIT;



-- Stage 10P tenant-aware messaging (migration 017).
BEGIN;

-- Serialize tenant assignment/conversation creation with the backfill. The
-- migration is transactional so assignment inserts resume through the new
-- conversation trigger only after tenant keys and constraints are installed.
LOCK TABLE dataquest.dq_mentor_learner_assignments IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE dataquest.dq_conversations
  ADD COLUMN IF NOT EXISTS organization_id UUID,
  ADD COLUMN IF NOT EXISTS mentor_membership_id UUID,
  ADD COLUMN IF NOT EXISTS learner_membership_id UUID,
  ADD COLUMN IF NOT EXISTS mentor_id UUID,
  ADD COLUMN IF NOT EXISTS learner_id UUID;
ALTER TABLE dataquest.dq_messages
  ADD COLUMN IF NOT EXISTS organization_id UUID,
  ADD COLUMN IF NOT EXISTS mentor_membership_id UUID,
  ADD COLUMN IF NOT EXISTS learner_membership_id UUID,
  ADD COLUMN IF NOT EXISTS sender_membership_id UUID,
  ADD COLUMN IF NOT EXISTS recipient_membership_id UUID;

-- Tenant assignments have an authoritative composite identity from migration
-- 015. Existing legacy rows remain completely NULL-scoped.
INSERT INTO dataquest.dq_conversations (assignment_id)
SELECT id FROM dataquest.dq_mentor_learner_assignments
ON CONFLICT (assignment_id) DO NOTHING;

UPDATE dataquest.dq_conversations c
   SET organization_id=a.organization_id,
       mentor_membership_id=a.mentor_membership_id,
       learner_membership_id=a.learner_membership_id,
       mentor_id=a.mentor_id,
       learner_id=a.learner_id
  FROM dataquest.dq_mentor_learner_assignments a
 WHERE a.id=c.assignment_id AND a.organization_id IS NOT NULL
   AND c.organization_id IS NULL;

UPDATE dataquest.dq_messages m
   SET organization_id=c.organization_id,
       mentor_membership_id=c.mentor_membership_id,
       learner_membership_id=c.learner_membership_id,
       sender_membership_id=CASE WHEN m.sender_role='mentor' THEN c.mentor_membership_id ELSE c.learner_membership_id END,
       recipient_membership_id=CASE WHEN m.sender_role='mentor' THEN c.learner_membership_id ELSE c.mentor_membership_id END
  FROM dataquest.dq_conversations c
 WHERE c.id=m.conversation_id AND c.organization_id IS NOT NULL
   AND m.organization_id IS NULL;

ALTER TABLE dataquest.dq_conversations
  ADD CONSTRAINT dq_conversation_tenant_fields_together CHECK (
    (organization_id IS NULL AND mentor_membership_id IS NULL AND learner_membership_id IS NULL
      AND mentor_id IS NULL AND learner_id IS NULL) OR
    (organization_id IS NOT NULL AND mentor_membership_id IS NOT NULL AND learner_membership_id IS NOT NULL
      AND mentor_id IS NOT NULL AND learner_id IS NOT NULL)
  );
ALTER TABLE dataquest.dq_messages
  ADD CONSTRAINT dq_message_tenant_fields_together CHECK (
    (organization_id IS NULL AND mentor_membership_id IS NULL AND learner_membership_id IS NULL
      AND sender_membership_id IS NULL AND recipient_membership_id IS NULL) OR
    (organization_id IS NOT NULL AND mentor_membership_id IS NOT NULL AND learner_membership_id IS NOT NULL
      AND sender_membership_id IS NOT NULL AND recipient_membership_id IS NOT NULL)
  );

CREATE UNIQUE INDEX IF NOT EXISTS dq_conversations_tenant_identity_unique
  ON dataquest.dq_conversations (id, organization_id, mentor_membership_id, learner_membership_id, assignment_id, mentor_id, learner_id);
CREATE UNIQUE INDEX IF NOT EXISTS dq_conversations_tenant_message_fk_unique
  ON dataquest.dq_conversations (id, organization_id, mentor_membership_id, learner_membership_id);
ALTER TABLE dataquest.dq_conversations
  ADD CONSTRAINT dq_conversation_tenant_assignment_fk
    FOREIGN KEY (assignment_id, organization_id, mentor_membership_id, learner_membership_id, mentor_id, learner_id)
    REFERENCES dataquest.dq_mentor_learner_assignments
      (id, organization_id, mentor_membership_id, learner_membership_id, mentor_id, learner_id)
    ON DELETE RESTRICT;
ALTER TABLE dataquest.dq_messages
  ADD CONSTRAINT dq_message_tenant_conversation_fk
    FOREIGN KEY (conversation_id, organization_id, mentor_membership_id, learner_membership_id)
    REFERENCES dataquest.dq_conversations (id, organization_id, mentor_membership_id, learner_membership_id)
    ON DELETE RESTRICT,
  ADD CONSTRAINT dq_message_sender_membership_fk
    FOREIGN KEY (sender_membership_id, organization_id, sender_id)
    REFERENCES dataquest.dq_organization_memberships (id, organization_id, learner_id)
    ON DELETE RESTRICT,
  ADD CONSTRAINT dq_message_recipient_membership_fk
    FOREIGN KEY (recipient_membership_id, organization_id, recipient_id)
    REFERENCES dataquest.dq_organization_memberships (id, organization_id, learner_id)
    ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS dq_conversations_tenant_mentor_recent_idx
  ON dataquest.dq_conversations (organization_id, mentor_membership_id, last_message_at DESC)
  WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dq_conversations_tenant_learner_recent_idx
  ON dataquest.dq_conversations (organization_id, learner_membership_id, last_message_at DESC)
  WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dq_messages_tenant_thread_history_idx
  ON dataquest.dq_messages (conversation_id, organization_id, mentor_membership_id, learner_membership_id, created_at DESC, id DESC)
  WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dq_messages_tenant_recipient_unread_idx
  ON dataquest.dq_messages (organization_id, recipient_membership_id, recipient_id, conversation_id, created_at DESC)
  WHERE organization_id IS NOT NULL AND read_at IS NULL;

CREATE OR REPLACE FUNCTION dataquest.enforce_conversation_assignment_identity()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  assignment_org UUID;
  assignment_mentor_membership UUID;
  assignment_learner_membership UUID;
  assignment_mentor UUID;
  assignment_learner UUID;
BEGIN
  IF TG_OP='UPDATE' AND (
    NEW.assignment_id IS DISTINCT FROM OLD.assignment_id OR
    NEW.organization_id IS DISTINCT FROM OLD.organization_id OR
    NEW.mentor_membership_id IS DISTINCT FROM OLD.mentor_membership_id OR
    NEW.learner_membership_id IS DISTINCT FROM OLD.learner_membership_id OR
    NEW.mentor_id IS DISTINCT FROM OLD.mentor_id OR
    NEW.learner_id IS DISTINCT FROM OLD.learner_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Conversation ownership is immutable';
  END IF;

  SELECT organization_id, mentor_membership_id, learner_membership_id, mentor_id, learner_id
    INTO assignment_org, assignment_mentor_membership, assignment_learner_membership, assignment_mentor, assignment_learner
    FROM dataquest.dq_mentor_learner_assignments WHERE id=NEW.assignment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'Conversation assignment not found';
  END IF;
  IF NEW.organization_id IS DISTINCT FROM assignment_org OR
     NEW.mentor_membership_id IS DISTINCT FROM assignment_mentor_membership OR
     NEW.learner_membership_id IS DISTINCT FROM assignment_learner_membership OR
     NEW.mentor_id IS DISTINCT FROM assignment_mentor OR NEW.learner_id IS DISTINCT FROM assignment_learner THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Conversation must match its assignment';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_conversation_assignment_identity_guard ON dataquest.dq_conversations;
CREATE TRIGGER dq_conversation_assignment_identity_guard
  BEFORE INSERT OR UPDATE ON dataquest.dq_conversations
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_conversation_assignment_identity();

CREATE OR REPLACE FUNCTION dataquest.create_assignment_conversation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO dataquest.dq_conversations
    (assignment_id, organization_id, mentor_membership_id, learner_membership_id, mentor_id, learner_id)
  VALUES
    (NEW.id, NEW.organization_id, NEW.mentor_membership_id, NEW.learner_membership_id, NEW.mentor_id, NEW.learner_id)
  ON CONFLICT (assignment_id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION dataquest.enforce_message_assignment_participants()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  assignment_org UUID;
  mentor_membership UUID;
  learner_membership UUID;
  assignment_mentor UUID;
  assignment_learner UUID;
  mentor_role TEXT;
  learner_role TEXT;
  mentor_membership_role TEXT;
  learner_membership_role TEXT;
  mentor_status TEXT;
  learner_status TEXT;
  organization_status TEXT;
  mentor_account_status TEXT;
  learner_account_status TEXT;
BEGIN
  SELECT c.organization_id,c.mentor_membership_id,c.learner_membership_id,c.mentor_id,c.learner_id,
         o.status,mentor.role,learner.role,mm.role,lm.role,mm.status,lm.status,mentor.account_status,learner.account_status
    INTO assignment_org,mentor_membership,learner_membership,assignment_mentor,assignment_learner,
         organization_status,mentor_role,learner_role,mentor_membership_role,learner_membership_role,
         mentor_status,learner_status,mentor_account_status,learner_account_status
  FROM dataquest.dq_conversations c
  JOIN dataquest.dq_mentor_learner_assignments a ON a.id=c.assignment_id
  JOIN dataquest.dq_learners mentor ON mentor.id=a.mentor_id
  JOIN dataquest.dq_learners learner ON learner.id=a.learner_id
  LEFT JOIN dataquest.dq_organizations o ON o.id=a.organization_id
  LEFT JOIN dataquest.dq_organization_memberships mm ON mm.id=a.mentor_membership_id
    AND mm.organization_id=a.organization_id AND mm.learner_id=a.mentor_id
  LEFT JOIN dataquest.dq_organization_memberships lm ON lm.id=a.learner_membership_id
    AND lm.organization_id=a.organization_id AND lm.learner_id=a.learner_id
  WHERE c.id=NEW.conversation_id
  FOR SHARE OF c,a,mentor,learner;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'Conversation not found';
  END IF;

  IF assignment_org IS NULL THEN
    IF NEW.organization_id IS NOT NULL OR NEW.mentor_membership_id IS NOT NULL OR NEW.learner_membership_id IS NOT NULL
       OR NEW.sender_membership_id IS NOT NULL OR NEW.recipient_membership_id IS NOT NULL
       OR mentor_role IS DISTINCT FROM 'mentor' OR learner_role IS DISTINCT FROM 'student'
       OR NOT ((NEW.sender_id=assignment_mentor AND NEW.sender_role='mentor' AND NEW.recipient_id=assignment_learner)
            OR (NEW.sender_id=assignment_learner AND NEW.sender_role='student' AND NEW.recipient_id=assignment_mentor)) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Message participants must belong to the assigned conversation';
    END IF;
    RETURN NEW;
  END IF;

  SELECT o.status,mm.role,lm.role,mm.status,lm.status
    INTO organization_status,mentor_membership_role,learner_membership_role,mentor_status,learner_status
  FROM dataquest.dq_mentor_learner_assignments a
  JOIN dataquest.dq_organizations o ON o.id=a.organization_id
  JOIN dataquest.dq_organization_memberships mm ON mm.id=a.mentor_membership_id
    AND mm.organization_id=a.organization_id AND mm.learner_id=a.mentor_id
  JOIN dataquest.dq_organization_memberships lm ON lm.id=a.learner_membership_id
    AND lm.organization_id=a.organization_id AND lm.learner_id=a.learner_id
  WHERE a.id=(SELECT assignment_id FROM dataquest.dq_conversations WHERE id=NEW.conversation_id)
  FOR SHARE OF o,mm,lm;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Message requires an active organization assignment';
  END IF;

  IF NEW.organization_id IS DISTINCT FROM assignment_org OR
     NEW.mentor_membership_id IS DISTINCT FROM mentor_membership OR
     NEW.learner_membership_id IS DISTINCT FROM learner_membership OR
     organization_status IS DISTINCT FROM 'approved' OR mentor_membership_role IS DISTINCT FROM 'mentor'
     OR learner_membership_role IS DISTINCT FROM 'student' OR mentor_status IS DISTINCT FROM 'active'
     OR learner_status IS DISTINCT FROM 'active' OR mentor_account_status IS DISTINCT FROM 'active'
     OR learner_account_status IS DISTINCT FROM 'active' OR
     NOT ((NEW.sender_id=assignment_mentor AND NEW.sender_role='mentor' AND NEW.sender_membership_id=mentor_membership
           AND NEW.recipient_id=assignment_learner AND NEW.recipient_membership_id=learner_membership) OR
          (NEW.sender_id=assignment_learner AND NEW.sender_role='student' AND NEW.sender_membership_id=learner_membership
           AND NEW.recipient_id=assignment_mentor AND NEW.recipient_membership_id=mentor_membership)) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Message participants must belong to the active organization assignment';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION dataquest.preserve_message_history()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Messages are retained';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
     OR NEW.sender_id IS DISTINCT FROM OLD.sender_id OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
     OR NEW.sender_role IS DISTINCT FROM OLD.sender_role OR NEW.client_message_id IS DISTINCT FROM OLD.client_message_id
     OR NEW.content IS DISTINCT FROM OLD.content OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.mentor_membership_id IS DISTINCT FROM OLD.mentor_membership_id
     OR NEW.learner_membership_id IS DISTINCT FROM OLD.learner_membership_id
     OR NEW.sender_membership_id IS DISTINCT FROM OLD.sender_membership_id
     OR NEW.recipient_membership_id IS DISTINCT FROM OLD.recipient_membership_id THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Message history is immutable';
  END IF;
  IF OLD.read_at IS NOT NULL AND NEW.read_at IS DISTINCT FROM OLD.read_at THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Message read time cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;


-- Stage 10Q tenant-aware mentor scheduling (migration 018).
BEGIN;

-- Keep null-scoped legacy sessions untouched while binding tenant sessions to
-- the exact assignment memberships that authorized them.
LOCK TABLE dataquest.dq_mentor_learner_assignments IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE dataquest.dq_mentor_sessions
  ADD COLUMN IF NOT EXISTS organization_id UUID,
  ADD COLUMN IF NOT EXISTS mentor_membership_id UUID,
  ADD COLUMN IF NOT EXISTS learner_membership_id UUID;
ALTER TABLE dataquest.dq_mentor_session_events
  ADD COLUMN IF NOT EXISTS organization_id UUID,
  ADD COLUMN IF NOT EXISTS mentor_membership_id UUID,
  ADD COLUMN IF NOT EXISTS learner_membership_id UUID,
  ADD COLUMN IF NOT EXISTS actor_membership_id UUID;

-- These existing guards reject any UPDATE, including this additive ownership
-- backfill of completed sessions and append-only historical events.
DROP TRIGGER IF EXISTS dq_mentor_session_write_guard ON dataquest.dq_mentor_sessions;
DROP TRIGGER IF EXISTS dq_mentor_session_event_guard ON dataquest.dq_mentor_session_events;

UPDATE dataquest.dq_mentor_sessions s
   SET organization_id=a.organization_id,
       mentor_membership_id=a.mentor_membership_id,
       learner_membership_id=a.learner_membership_id
  FROM dataquest.dq_mentor_learner_assignments a
 WHERE a.id=s.assignment_id AND a.organization_id IS NOT NULL
   AND s.organization_id IS NULL;

UPDATE dataquest.dq_mentor_session_events e
   SET organization_id=s.organization_id,
       mentor_membership_id=s.mentor_membership_id,
       learner_membership_id=s.learner_membership_id,
       actor_membership_id=CASE WHEN e.actor_id=s.mentor_id THEN s.mentor_membership_id ELSE NULL END
  FROM dataquest.dq_mentor_sessions s
 WHERE s.id=e.session_id AND s.organization_id IS NOT NULL
   AND e.organization_id IS NULL;

ALTER TABLE dataquest.dq_mentor_sessions
  ADD CONSTRAINT dq_mentor_session_tenant_fields_together CHECK (
    (organization_id IS NULL AND mentor_membership_id IS NULL AND learner_membership_id IS NULL) OR
    (organization_id IS NOT NULL AND mentor_membership_id IS NOT NULL AND learner_membership_id IS NOT NULL)
  ),
  ADD CONSTRAINT dq_mentor_session_tenant_assignment_fk
    FOREIGN KEY (assignment_id,organization_id,mentor_membership_id,learner_membership_id,mentor_id,learner_id)
    REFERENCES dataquest.dq_mentor_learner_assignments
      (id,organization_id,mentor_membership_id,learner_membership_id,mentor_id,learner_id)
    ON DELETE RESTRICT;

ALTER TABLE dataquest.dq_mentor_session_events
  ADD CONSTRAINT dq_mentor_session_event_tenant_fields_together CHECK (
    (organization_id IS NULL AND mentor_membership_id IS NULL AND learner_membership_id IS NULL AND actor_membership_id IS NULL) OR
    (organization_id IS NOT NULL AND mentor_membership_id IS NOT NULL AND learner_membership_id IS NOT NULL AND actor_membership_id IS NOT NULL)
  );

CREATE UNIQUE INDEX IF NOT EXISTS dq_mentor_sessions_tenant_identity_unique
  ON dataquest.dq_mentor_sessions (id,organization_id,mentor_membership_id,learner_membership_id,assignment_id,mentor_id,learner_id);
CREATE UNIQUE INDEX IF NOT EXISTS dq_mentor_sessions_event_tenant_fk_unique
  ON dataquest.dq_mentor_sessions (id,organization_id,mentor_membership_id,learner_membership_id);
ALTER TABLE dataquest.dq_mentor_session_events
  ADD CONSTRAINT dq_mentor_session_event_tenant_session_fk
    FOREIGN KEY (session_id,organization_id,mentor_membership_id,learner_membership_id)
    REFERENCES dataquest.dq_mentor_sessions (id,organization_id,mentor_membership_id,learner_membership_id)
    ON DELETE RESTRICT,
  ADD CONSTRAINT dq_mentor_session_event_actor_membership_fk
    FOREIGN KEY (actor_membership_id,organization_id,actor_id)
    REFERENCES dataquest.dq_organization_memberships (id,organization_id,learner_id)
    ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS dq_mentor_sessions_tenant_mentor_start_idx
  ON dataquest.dq_mentor_sessions (organization_id,mentor_membership_id,starts_at DESC)
  WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dq_mentor_sessions_tenant_learner_start_idx
  ON dataquest.dq_mentor_sessions (organization_id,learner_membership_id,starts_at DESC)
  WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dq_mentor_session_events_tenant_history_idx
  ON dataquest.dq_mentor_session_events (organization_id,mentor_membership_id,learner_membership_id,session_id,created_at DESC,id DESC)
  WHERE organization_id IS NOT NULL;

CREATE OR REPLACE FUNCTION dataquest.enforce_tenant_mentor_session_identity()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  assignment_org UUID;
  assignment_mentor_membership UUID;
  assignment_learner_membership UUID;
  assignment_mentor UUID;
  assignment_learner UUID;
  organization_status TEXT;
  mentor_membership_role TEXT;
  mentor_membership_status TEXT;
  learner_membership_role TEXT;
  learner_membership_status TEXT;
  mentor_account_status TEXT;
  learner_account_status TEXT;
BEGIN
  IF TG_OP='UPDATE' AND (
    NEW.id IS DISTINCT FROM OLD.id OR NEW.assignment_id IS DISTINCT FROM OLD.assignment_id OR
    NEW.organization_id IS DISTINCT FROM OLD.organization_id OR
    NEW.mentor_membership_id IS DISTINCT FROM OLD.mentor_membership_id OR
    NEW.learner_membership_id IS DISTINCT FROM OLD.learner_membership_id OR
    NEW.mentor_id IS DISTINCT FROM OLD.mentor_id OR NEW.learner_id IS DISTINCT FROM OLD.learner_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Session ownership is immutable';
  END IF;

  SELECT a.organization_id,a.mentor_membership_id,a.learner_membership_id,a.mentor_id,a.learner_id,
         mentor.account_status,learner.account_status
    INTO assignment_org,assignment_mentor_membership,assignment_learner_membership,assignment_mentor,assignment_learner,
         mentor_account_status,learner_account_status
  FROM dataquest.dq_mentor_learner_assignments a
  JOIN dataquest.dq_learners mentor ON mentor.id=a.mentor_id
  JOIN dataquest.dq_learners learner ON learner.id=a.learner_id
  WHERE a.id=NEW.assignment_id
  FOR SHARE OF a,mentor,learner;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='23503', MESSAGE='Session assignment not found';
  END IF;

  IF assignment_org IS NULL THEN
    IF NEW.organization_id IS NOT NULL OR NEW.mentor_membership_id IS NOT NULL OR NEW.learner_membership_id IS NOT NULL
       OR NEW.mentor_id IS DISTINCT FROM assignment_mentor OR NEW.learner_id IS DISTINCT FROM assignment_learner THEN
      RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Legacy session must match its unscoped assignment';
    END IF;
    RETURN NEW;
  END IF;

  SELECT o.status,mm.role,mm.status,lm.role,lm.status
    INTO organization_status,mentor_membership_role,mentor_membership_status,learner_membership_role,learner_membership_status
  FROM dataquest.dq_mentor_learner_assignments a
  JOIN dataquest.dq_organizations o ON o.id=a.organization_id
  JOIN dataquest.dq_organization_memberships mm ON mm.id=a.mentor_membership_id
    AND mm.organization_id=a.organization_id AND mm.learner_id=a.mentor_id
  JOIN dataquest.dq_organization_memberships lm ON lm.id=a.learner_membership_id
    AND lm.organization_id=a.organization_id AND lm.learner_id=a.learner_id
  WHERE a.id=NEW.assignment_id
  FOR SHARE OF o,mm,lm;
  IF NOT FOUND OR NEW.organization_id IS DISTINCT FROM assignment_org
     OR NEW.mentor_membership_id IS DISTINCT FROM assignment_mentor_membership
     OR NEW.learner_membership_id IS DISTINCT FROM assignment_learner_membership
     OR NEW.mentor_id IS DISTINCT FROM assignment_mentor OR NEW.learner_id IS DISTINCT FROM assignment_learner
     OR organization_status IS DISTINCT FROM 'approved'
     OR mentor_membership_role IS DISTINCT FROM 'mentor' OR mentor_membership_status IS DISTINCT FROM 'active'
     OR learner_membership_role IS DISTINCT FROM 'student' OR learner_membership_status IS DISTINCT FROM 'active'
     OR mentor_account_status IS DISTINCT FROM 'active' OR learner_account_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Session requires an active assignment in the approved organization';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_tenant_mentor_session_identity_guard ON dataquest.dq_mentor_sessions;
CREATE TRIGGER dq_tenant_mentor_session_identity_guard
  BEFORE INSERT OR UPDATE ON dataquest.dq_mentor_sessions
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_tenant_mentor_session_identity();

CREATE OR REPLACE FUNCTION dataquest.enforce_mentor_session_event()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  session_mentor UUID;
  session_learner UUID;
  session_assignment UUID;
  session_organization UUID;
  session_mentor_membership UUID;
  session_learner_membership UUID;
  session_status TEXT;
  session_starts_at TIMESTAMPTZ;
  session_ends_at TIMESTAMPTZ;
  session_time_zone TEXT;
  session_meeting_url TEXT;
  actor_role TEXT;
  actor_status TEXT;
  actor_membership_role TEXT;
  actor_membership_status TEXT;
  organization_status TEXT;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Session events are append-only';
  END IF;
  SELECT s.mentor_id,s.learner_id,s.assignment_id,s.organization_id,s.mentor_membership_id,s.learner_membership_id,
         s.status,s.starts_at,s.ends_at,s.time_zone,s.meeting_url,l.role,l.account_status
    INTO session_mentor,session_learner,session_assignment,session_organization,session_mentor_membership,session_learner_membership,
         session_status,session_starts_at,session_ends_at,session_time_zone,session_meeting_url,actor_role,actor_status
  FROM dataquest.dq_mentor_sessions s
  JOIN dataquest.dq_learners l ON l.id=s.mentor_id
  WHERE s.id=NEW.session_id
  FOR SHARE OF s,l;
  IF NOT FOUND OR NEW.actor_id IS DISTINCT FROM session_mentor THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Session event actor is not authorized';
  END IF;

  IF session_organization IS NULL THEN
    IF NEW.organization_id IS NOT NULL OR NEW.mentor_membership_id IS NOT NULL OR NEW.learner_membership_id IS NOT NULL
       OR NEW.actor_membership_id IS NOT NULL OR actor_role IS DISTINCT FROM 'mentor' OR actor_status IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Legacy event actor is not authorized';
    END IF;
  ELSE
    SELECT o.status,m.role,m.status INTO organization_status,actor_membership_role,actor_membership_status
    FROM dataquest.dq_organizations o
    JOIN dataquest.dq_organization_memberships m ON m.id=session_mentor_membership
      AND m.organization_id=o.id AND m.learner_id=session_mentor
    WHERE o.id=session_organization
    FOR SHARE OF o,m;
    IF NOT FOUND OR NEW.organization_id IS DISTINCT FROM session_organization
       OR NEW.mentor_membership_id IS DISTINCT FROM session_mentor_membership
       OR NEW.learner_membership_id IS DISTINCT FROM session_learner_membership
       OR NEW.actor_membership_id IS DISTINCT FROM session_mentor_membership
       OR organization_status IS DISTINCT FROM 'approved' OR actor_membership_role IS DISTINCT FROM 'mentor'
       OR actor_membership_status IS DISTINCT FROM 'active' OR actor_status IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Tenant event actor is not authorized';
    END IF;
  END IF;

  IF NEW.new_status IS DISTINCT FROM session_status OR NEW.new_starts_at IS DISTINCT FROM session_starts_at
     OR NEW.new_ends_at IS DISTINCT FROM session_ends_at OR NEW.new_time_zone IS DISTINCT FROM session_time_zone
     OR NEW.new_meeting_url IS DISTINCT FROM session_meeting_url THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Session event does not match the saved session';
  END IF;
  IF NEW.action='completed' AND session_ends_at>now() THEN
    RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='A session cannot be completed before it ends';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER dq_mentor_session_write_guard
  BEFORE INSERT OR UPDATE OR DELETE ON dataquest.dq_mentor_sessions
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_mentor_session_write();
CREATE TRIGGER dq_mentor_session_event_guard
  BEFORE INSERT OR UPDATE OR DELETE ON dataquest.dq_mentor_session_events
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_mentor_session_event();

COMMIT;

-- Stage 11B Platform Administrator authorization (migration 019).
-- Platform Administrator grants are independent from student/mentor
-- roles. No account is granted administrator access by this schema snapshot.
BEGIN;

CREATE TABLE IF NOT EXISTS dataquest.dq_platform_admin_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id UUID NOT NULL
    REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT,
  granted_by_learner_id UUID
    REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT,
  grant_source TEXT NOT NULL CHECK (grant_source IN ('out_of_band', 'platform_admin')),
  grant_reference TEXT NOT NULL CHECK (length(btrim(grant_reference)) BETWEEN 1 AND 500),
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_by_learner_id UUID
    REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT,
  revoke_source TEXT CHECK (revoke_source IN ('out_of_band', 'platform_admin')),
  revoke_reference TEXT CHECK (revoke_reference IS NULL OR length(btrim(revoke_reference)) BETWEEN 1 AND 500),
  revoked_at TIMESTAMPTZ,
  CONSTRAINT dq_platform_admin_grant_source_valid CHECK (
    (grant_source = 'out_of_band' AND granted_by_learner_id IS NULL) OR
    (grant_source = 'platform_admin' AND granted_by_learner_id IS NOT NULL)
  ),
  CONSTRAINT dq_platform_admin_grant_not_self_approved CHECK (
    granted_by_learner_id IS NULL OR granted_by_learner_id <> learner_id
  ),
  CONSTRAINT dq_platform_admin_revocation_metadata_valid CHECK (
    (revoked_at IS NULL AND revoked_by_learner_id IS NULL AND revoke_source IS NULL AND revoke_reference IS NULL) OR
    (revoked_at IS NOT NULL AND revoke_source IS NOT NULL AND revoke_reference IS NOT NULL AND
      ((revoke_source = 'out_of_band' AND revoked_by_learner_id IS NULL) OR
       (revoke_source = 'platform_admin' AND revoked_by_learner_id IS NOT NULL)))
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS dq_platform_admin_one_active_grant_idx
  ON dataquest.dq_platform_admin_grants ((true))
  WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS dq_platform_admin_grants_learner_history_idx
  ON dataquest.dq_platform_admin_grants (learner_id, granted_at DESC);

CREATE TABLE IF NOT EXISTS dataquest.dq_platform_admin_audit (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  grant_id UUID NOT NULL
    REFERENCES dataquest.dq_platform_admin_grants(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (action IN ('granted', 'revoked')),
  target_learner_id UUID NOT NULL
    REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT,
  actor_learner_id UUID
    REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT,
  actor_source TEXT NOT NULL CHECK (actor_source IN ('out_of_band', 'platform_admin')),
  action_reference TEXT NOT NULL CHECK (length(btrim(action_reference)) BETWEEN 1 AND 500),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dq_platform_admin_audit_actor_source_valid CHECK (
    (actor_source = 'out_of_band' AND actor_learner_id IS NULL) OR
    (actor_source = 'platform_admin' AND actor_learner_id IS NOT NULL)
  ),
  CONSTRAINT dq_platform_admin_audit_grant_action_unique UNIQUE (grant_id, action)
);
CREATE INDEX IF NOT EXISTS dq_platform_admin_audit_time_idx
  ON dataquest.dq_platform_admin_audit (occurred_at DESC);
CREATE INDEX IF NOT EXISTS dq_platform_admin_audit_target_time_idx
  ON dataquest.dq_platform_admin_audit (target_learner_id, occurred_at DESC);

CREATE OR REPLACE FUNCTION dataquest.audit_platform_admin_grant()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO dataquest.dq_platform_admin_audit
      (grant_id, action, target_learner_id, actor_learner_id, actor_source, action_reference, occurred_at)
    VALUES
      (NEW.id, 'granted', NEW.learner_id, NEW.granted_by_learner_id, NEW.grant_source, NEW.grant_reference, NEW.granted_at);
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR
       NEW.id IS DISTINCT FROM OLD.id OR NEW.learner_id IS DISTINCT FROM OLD.learner_id OR
       NEW.granted_by_learner_id IS DISTINCT FROM OLD.granted_by_learner_id OR
       NEW.grant_source IS DISTINCT FROM OLD.grant_source OR
       NEW.grant_reference IS DISTINCT FROM OLD.grant_reference OR
       NEW.granted_at IS DISTINCT FROM OLD.granted_at THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Platform administrator grant history is immutable';
    END IF;

    INSERT INTO dataquest.dq_platform_admin_audit
      (grant_id, action, target_learner_id, actor_learner_id, actor_source, action_reference, occurred_at)
    VALUES
      (NEW.id, 'revoked', NEW.learner_id, NEW.revoked_by_learner_id, NEW.revoke_source, NEW.revoke_reference, NEW.revoked_at);
    RETURN NEW;
  END IF;

  RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Platform administrator grants cannot be deleted';
END;
$$;

CREATE OR REPLACE FUNCTION dataquest.prevent_platform_admin_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Platform administrator audit history is append-only';
END;
$$;

DROP TRIGGER IF EXISTS dq_platform_admin_grant_audit_trigger ON dataquest.dq_platform_admin_grants;
CREATE TRIGGER dq_platform_admin_grant_audit_trigger
  AFTER INSERT OR UPDATE OR DELETE ON dataquest.dq_platform_admin_grants
  FOR EACH ROW EXECUTE FUNCTION dataquest.audit_platform_admin_grant();

DROP TRIGGER IF EXISTS dq_platform_admin_audit_immutable_trigger ON dataquest.dq_platform_admin_audit;
CREATE TRIGGER dq_platform_admin_audit_immutable_trigger
  BEFORE UPDATE OR DELETE ON dataquest.dq_platform_admin_audit
  FOR EACH ROW EXECUTE FUNCTION dataquest.prevent_platform_admin_audit_mutation();

COMMIT;

-- Stage 11F student registration approval (migration 020).
BEGIN;

-- Do not rewrite old accounts. Refuse the index change if pre-existing duplicate
-- normalized identities need an operator review first.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM dataquest.dq_learners
    GROUP BY lower(btrim(email)) HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Duplicate normalized account emails must be reviewed before migration 020';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM dataquest.dq_learners
    WHERE phone IS NOT NULL AND btrim(phone) <> ''
    GROUP BY regexp_replace(phone, '[^0-9]', '', 'g')
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Duplicate normalized account phones must be reviewed before migration 020';
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS dq_learners_normalized_email_unique
  ON dataquest.dq_learners (lower(btrim(email)));
CREATE UNIQUE INDEX IF NOT EXISTS dq_learners_normalized_phone_unique
  ON dataquest.dq_learners (regexp_replace(phone, '[^0-9]', '', 'g'))
  WHERE phone IS NOT NULL AND btrim(phone) <> '';

-- New applicants have an ordinary student account row with account_status
-- pending. Email verification is separate from the review decision.
CREATE TABLE IF NOT EXISTS dataquest.dq_student_registration_requests (
  learner_id UUID PRIMARY KEY
    REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  email_verified_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by_learner_id UUID
    REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT,
  CONSTRAINT dq_student_registration_review_state_valid CHECK (
    (status = 'pending' AND reviewed_at IS NULL AND reviewed_by_learner_id IS NULL) OR
    (status IN ('approved', 'rejected') AND reviewed_at IS NOT NULL AND reviewed_by_learner_id IS NOT NULL)
  ),
  CONSTRAINT dq_student_registration_no_self_approval CHECK (
    reviewed_by_learner_id IS NULL OR reviewed_by_learner_id <> learner_id
  )
);
CREATE INDEX IF NOT EXISTS dq_student_registration_pending_idx
  ON dataquest.dq_student_registration_requests (submitted_at, learner_id)
  WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS dataquest.dq_student_registration_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  learner_id UUID NOT NULL
    REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (action IN ('submitted', 'approved', 'rejected')),
  actor_learner_id UUID
    REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT,
  actor_source TEXT NOT NULL CHECK (actor_source IN ('public_registration', 'platform_admin')),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dq_student_registration_event_actor_valid CHECK (
    (action = 'submitted' AND actor_source = 'public_registration' AND actor_learner_id IS NULL) OR
    (action IN ('approved', 'rejected') AND actor_source = 'platform_admin' AND actor_learner_id IS NOT NULL)
  ),
  CONSTRAINT dq_student_registration_event_no_self_review CHECK (
    actor_learner_id IS NULL OR actor_learner_id <> learner_id
  )
);
CREATE INDEX IF NOT EXISTS dq_student_registration_events_learner_idx
  ON dataquest.dq_student_registration_events (learner_id, occurred_at DESC);

CREATE OR REPLACE FUNCTION dataquest.validate_student_registration_account_state()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  learner_role TEXT;
  learner_status TEXT;
  has_admin_grant BOOLEAN;
BEGIN
  SELECT role, account_status INTO learner_role, learner_status
  FROM dataquest.dq_learners WHERE id = NEW.learner_id FOR SHARE;

  IF NOT FOUND OR learner_role IS DISTINCT FROM 'student' OR
     (NEW.status = 'pending' AND learner_status IS DISTINCT FROM 'pending') OR
     (NEW.status = 'approved' AND learner_status IS DISTINCT FROM 'active') OR
     (NEW.status = 'rejected' AND learner_status IS DISTINCT FROM 'rejected') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Student registration and account states must agree';
  END IF;

  IF TG_OP = 'UPDATE' AND (
    OLD.learner_id IS DISTINCT FROM NEW.learner_id OR
    OLD.submitted_at IS DISTINCT FROM NEW.submitted_at OR
    OLD.email_verified_at IS DISTINCT FROM NEW.email_verified_at OR
    OLD.status IS DISTINCT FROM 'pending' OR
    NEW.status NOT IN ('approved', 'rejected')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Student registration decisions are immutable';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.status IN ('approved', 'rejected') THEN
    SELECT EXISTS (
      SELECT 1 FROM dataquest.dq_platform_admin_grants g
      JOIN dataquest.dq_learners admin ON admin.id = g.learner_id
      WHERE g.learner_id = NEW.reviewed_by_learner_id
        AND g.revoked_at IS NULL AND admin.account_status = 'active'
    ) INTO has_admin_grant;
    IF NOT has_admin_grant THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Student registration decisions require an active platform administrator';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION dataquest.audit_student_registration_decision()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO dataquest.dq_student_registration_events
      (learner_id, action, actor_learner_id, actor_source, occurred_at)
    VALUES (NEW.learner_id, 'submitted', NULL, 'public_registration', NEW.submitted_at);
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    INSERT INTO dataquest.dq_student_registration_events
      (learner_id, action, actor_learner_id, actor_source, occurred_at)
    VALUES (NEW.learner_id, NEW.status, NEW.reviewed_by_learner_id, 'platform_admin', NEW.reviewed_at);
    RETURN NEW;
  END IF;

  RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Student registration history cannot be deleted';
END;
$$;

CREATE OR REPLACE FUNCTION dataquest.prevent_student_registration_event_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Student registration event history is append-only';
END;
$$;

DROP TRIGGER IF EXISTS dq_student_registration_account_state_guard ON dataquest.dq_student_registration_requests;
CREATE TRIGGER dq_student_registration_account_state_guard
  BEFORE INSERT OR UPDATE ON dataquest.dq_student_registration_requests
  FOR EACH ROW EXECUTE FUNCTION dataquest.validate_student_registration_account_state();

DROP TRIGGER IF EXISTS dq_student_registration_audit_trigger ON dataquest.dq_student_registration_requests;
CREATE TRIGGER dq_student_registration_audit_trigger
  AFTER INSERT OR UPDATE OR DELETE ON dataquest.dq_student_registration_requests
  FOR EACH ROW EXECUTE FUNCTION dataquest.audit_student_registration_decision();

DROP TRIGGER IF EXISTS dq_student_registration_events_immutable_trigger ON dataquest.dq_student_registration_events;
CREATE TRIGGER dq_student_registration_events_immutable_trigger
  BEFORE UPDATE OR DELETE ON dataquest.dq_student_registration_events
  FOR EACH ROW EXECUTE FUNCTION dataquest.prevent_student_registration_event_mutation();

COMMIT;

