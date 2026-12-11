BEGIN;

-- Stage 10A: additive tenant foundation only. Existing accounts and records are
-- intentionally left unmapped until an authoritative organization mapping exists.
CREATE TABLE IF NOT EXISTS dataquest.dq_organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  slug TEXT NOT NULL UNIQUE CHECK (
    slug = lower(slug) AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 100
  ),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_at TIMESTAMPTZ,
  approval_reference TEXT,
  CONSTRAINT dq_organizations_approval_metadata_valid CHECK (
    (status = 'approved' AND approved_at IS NOT NULL) OR
    (status = 'pending' AND approved_at IS NULL) OR
    status = 'suspended'
  )
);
CREATE INDEX IF NOT EXISTS dq_organizations_status_created_idx
  ON dataquest.dq_organizations (status, created_at DESC);

-- A released claim remains in history, but no longer reserves the domain.
-- The partial unique index serializes concurrent active claims in PostgreSQL.
CREATE TABLE IF NOT EXISTS dataquest.dq_organization_domains (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL
    REFERENCES dataquest.dq_organizations(id) ON DELETE RESTRICT,
  normalized_domain TEXT NOT NULL CHECK (
    normalized_domain = lower(normalized_domain) AND
    length(normalized_domain) BETWEEN 4 AND 253 AND
    normalized_domain ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?([.][a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$' AND
    normalized_domain !~ '^[0-9]+[.][0-9]+[.][0-9]+[.][0-9]+$'
  ),
  claim_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (claim_status IN ('pending', 'verified', 'reverification_required', 'released')),
  challenge_hash TEXT,
  challenge_expires_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ,
  last_reverified_at TIMESTAMPTZ,
  reverification_due_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dq_organization_domain_challenge_hash_valid CHECK (
    challenge_hash IS NULL OR challenge_hash ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT dq_organization_domain_lifecycle_valid CHECK (
    (claim_status IN ('pending', 'reverification_required') AND
      challenge_hash IS NOT NULL AND challenge_expires_at IS NOT NULL) OR
    (claim_status IN ('verified', 'released') AND
      challenge_hash IS NULL AND challenge_expires_at IS NULL)
  ) AND (claim_status <> 'verified' OR
    (verified_at IS NOT NULL AND last_verified_at IS NOT NULL)),
  CONSTRAINT dq_organization_domain_verification_metadata_valid CHECK (
    (verified_at IS NULL AND last_verified_at IS NULL AND last_reverified_at IS NULL) OR
    (verified_at IS NOT NULL AND last_verified_at IS NOT NULL AND last_verified_at >= verified_at AND
      (last_reverified_at IS NULL OR last_reverified_at >= verified_at))
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS dq_organization_domains_active_claim_unique
  ON dataquest.dq_organization_domains (normalized_domain)
  WHERE claim_status <> 'released';
CREATE INDEX IF NOT EXISTS dq_organization_domains_org_status_idx
  ON dataquest.dq_organization_domains (organization_id, claim_status);
CREATE INDEX IF NOT EXISTS dq_organization_domains_reverification_due_idx
  ON dataquest.dq_organization_domains (reverification_due_at)
  WHERE claim_status = 'verified' AND reverification_due_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS dataquest.dq_organization_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL
    REFERENCES dataquest.dq_organizations(id) ON DELETE RESTRICT,
  learner_id UUID NOT NULL
    REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT,
  role TEXT NOT NULL CHECK (role IN ('student', 'mentor')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'revoked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  activated_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  CONSTRAINT dq_organization_membership_unique UNIQUE (organization_id, learner_id),
  CONSTRAINT dq_organization_membership_id_org_learner_unique
    UNIQUE (id, organization_id, learner_id),
  CONSTRAINT dq_organization_membership_lifecycle_valid CHECK (
    (status = 'pending' AND activated_at IS NULL AND revoked_at IS NULL) OR
    (status = 'active' AND activated_at IS NOT NULL AND revoked_at IS NULL) OR
    (status = 'revoked' AND revoked_at IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS dq_organization_memberships_learner_status_idx
  ON dataquest.dq_organization_memberships (learner_id, status, organization_id);
CREATE INDEX IF NOT EXISTS dq_organization_memberships_org_role_status_idx
  ON dataquest.dq_organization_memberships (organization_id, role, status, learner_id);

-- Nullable assignment references prepare a composite same-organization link.
-- Existing assignments remain NULL and retain their current behavior. No
-- existing assignment or learner is backfilled or made tenant-visible here.
ALTER TABLE dataquest.dq_mentor_learner_assignments
  ADD COLUMN IF NOT EXISTS organization_id UUID,
  ADD COLUMN IF NOT EXISTS mentor_membership_id UUID,
  ADD COLUMN IF NOT EXISTS learner_membership_id UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'dataquest.dq_mentor_learner_assignments'::regclass
      AND conname = 'dq_mentor_assignment_membership_fields_together'
  ) THEN
    ALTER TABLE dataquest.dq_mentor_learner_assignments
      ADD CONSTRAINT dq_mentor_assignment_membership_fields_together CHECK (
        (organization_id IS NULL AND mentor_membership_id IS NULL AND learner_membership_id IS NULL) OR
        (organization_id IS NOT NULL AND mentor_membership_id IS NOT NULL AND learner_membership_id IS NOT NULL)
      );
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'dataquest.dq_mentor_learner_assignments'::regclass
      AND conname = 'dq_mentor_assignment_mentor_membership_fk'
  ) THEN
    ALTER TABLE dataquest.dq_mentor_learner_assignments
      ADD CONSTRAINT dq_mentor_assignment_mentor_membership_fk
      FOREIGN KEY (mentor_membership_id, organization_id, mentor_id)
      REFERENCES dataquest.dq_organization_memberships (id, organization_id, learner_id)
      ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'dataquest.dq_mentor_learner_assignments'::regclass
      AND conname = 'dq_mentor_assignment_learner_membership_fk'
  ) THEN
    ALTER TABLE dataquest.dq_mentor_learner_assignments
      ADD CONSTRAINT dq_mentor_assignment_learner_membership_fk
      FOREIGN KEY (learner_membership_id, organization_id, learner_id)
      REFERENCES dataquest.dq_organization_memberships (id, organization_id, learner_id)
      ON DELETE RESTRICT;
  END IF;
END;
$$;

COMMIT;
