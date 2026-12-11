-- Version 003: persist learner-scoped quiz attempts and server-side answer keys.
CREATE TABLE IF NOT EXISTS dataquest.dq_quiz_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  day_number INTEGER NOT NULL CHECK (day_number BETWEEN 1 AND 90),
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted')),
  score INTEGER,
  total_questions INTEGER NOT NULL CHECK (total_questions BETWEEN 1 AND 50),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at TIMESTAMPTZ,
  CONSTRAINT dq_quiz_attempt_score_valid CHECK (score IS NULL OR (score >= 0 AND score <= total_questions)),
  CONSTRAINT dq_quiz_attempt_submission_consistent CHECK (
    (status = 'in_progress' AND score IS NULL AND submitted_at IS NULL) OR
    (status = 'submitted' AND score IS NOT NULL AND submitted_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS dq_quiz_attempts_learner_day_idx
  ON dataquest.dq_quiz_attempts (learner_id, day_number, started_at DESC);

CREATE TABLE IF NOT EXISTS dataquest.dq_quiz_attempt_questions (
  attempt_id UUID NOT NULL REFERENCES dataquest.dq_quiz_attempts(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL CHECK (question_id ~ '^day-[1-9][0-9]?-q-[1-9][0-9]*$'),
  correct_option_index SMALLINT NOT NULL CHECK (correct_option_index BETWEEN 0 AND 3),
  submitted_option_index SMALLINT CHECK (submitted_option_index BETWEEN 0 AND 3),
  PRIMARY KEY (attempt_id, question_id)
);
