-- Version 001: establish an empty ledger for future server-verified XP awards.
-- Historical dq_day_progress.xp_earned values are deliberately not imported.
-- The current schema has no organization/course key; revisit this scope when
-- real multi-organization identifiers are introduced, before enabling awards.
CREATE TABLE IF NOT EXISTS dataquest.dq_xp_awards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  day_number INTEGER NOT NULL CHECK (day_number BETWEEN 1 AND 90),
  xp_amount INTEGER NOT NULL CHECK (xp_amount > 0),
  awarded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dq_xp_awards_learner_day_unique UNIQUE (learner_id, day_number)
);
