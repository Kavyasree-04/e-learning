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
