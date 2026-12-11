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
