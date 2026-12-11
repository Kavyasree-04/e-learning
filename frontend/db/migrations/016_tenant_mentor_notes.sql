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
