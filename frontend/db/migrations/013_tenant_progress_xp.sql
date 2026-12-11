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
