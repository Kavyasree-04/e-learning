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
