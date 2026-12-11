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
