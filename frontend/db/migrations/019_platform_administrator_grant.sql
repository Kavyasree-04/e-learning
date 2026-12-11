BEGIN;

-- Stage 11B Platform Administrator authorization (migration 019).
-- A Platform Administrator grant is independent of the learner's student or
-- mentor role. This migration intentionally creates no grant for any account.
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

-- This partial unique index is the database-level single-active-admin rule.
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
