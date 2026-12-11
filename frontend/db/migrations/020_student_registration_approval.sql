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
