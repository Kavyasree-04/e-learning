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
