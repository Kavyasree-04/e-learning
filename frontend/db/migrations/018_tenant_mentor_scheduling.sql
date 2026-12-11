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
