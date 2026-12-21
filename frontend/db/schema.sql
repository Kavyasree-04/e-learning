CREATE SCHEMA IF NOT EXISTS dataquest;

CREATE TABLE IF NOT EXISTS dataquest.dq_learners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL DEFAULT 'Learner',
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student','mentor')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE dataquest.dq_learners ADD COLUMN IF NOT EXISTS password_hash TEXT;
ALTER TABLE dataquest.dq_learners ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE dataquest.dq_learners ADD COLUMN IF NOT EXISTS account_status TEXT NOT NULL DEFAULT 'active';
CREATE TABLE IF NOT EXISTS dataquest.dq_auth_sessions (
  token_hash TEXT PRIMARY KEY,
  learner_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS dataquest.dq_password_resets (
  token_hash TEXT PRIMARY KEY,
  learner_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS dataquest.dq_day_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  day_number INTEGER NOT NULL CHECK (day_number BETWEEN 1 AND 90),
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','completed')),
  task_response TEXT NOT NULL DEFAULT '',
  xp_earned INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (learner_id, day_number)
);
ALTER TABLE dataquest.dq_day_progress ADD COLUMN IF NOT EXISTS practice_xp_earned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE dataquest.dq_day_progress ADD COLUMN IF NOT EXISTS quiz_xp_earned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE dataquest.dq_day_progress ADD COLUMN IF NOT EXISTS quiz_completed BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE dataquest.dq_day_progress ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'reviewed'));
ALTER TABLE dataquest.dq_day_progress ADD COLUMN IF NOT EXISTS mentor_feedback TEXT;
ALTER TABLE dataquest.dq_day_progress ADD COLUMN IF NOT EXISTS reviewed_by TEXT;
ALTER TABLE dataquest.dq_day_progress ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS dataquest.dq_quiz_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  day_number INTEGER NOT NULL CHECK (day_number BETWEEN 1 AND 90),
  attempt_number INTEGER NOT NULL DEFAULT 1,
  question_ids JSONB NOT NULL,
  answers JSONB NOT NULL,
  score INTEGER NOT NULL CHECK (score >= 0),
  total INTEGER NOT NULL CHECK (total > 0),
  percentage INTEGER NOT NULL CHECK (percentage BETWEEN 0 AND 100),
  passed BOOLEAN NOT NULL DEFAULT false,
  xp_awarded INTEGER NOT NULL DEFAULT 0,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS dataquest.dq_mentor_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  mentor_email TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dq_day_progress_updated_idx ON dataquest.dq_day_progress(updated_at DESC);
CREATE INDEX IF NOT EXISTS dq_day_progress_review_status_idx ON dataquest.dq_day_progress(review_status, updated_at DESC);
CREATE INDEX IF NOT EXISTS dq_quiz_attempts_learner_day_idx ON dataquest.dq_quiz_attempts(learner_id, day_number, submitted_at DESC);
