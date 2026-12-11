-- Version 004: persist randomized option order and enforce one active attempt.
ALTER TABLE dataquest.dq_quiz_attempt_questions
  ADD COLUMN IF NOT EXISTS option_order SMALLINT[] NOT NULL DEFAULT ARRAY[0, 1, 2, 3]::SMALLINT[];

ALTER TABLE dataquest.dq_quiz_attempt_questions
  ADD CONSTRAINT dq_quiz_attempt_option_order_valid
  CHECK (
    cardinality(option_order) = 4 AND
    array_position(option_order, 0::SMALLINT) IS NOT NULL AND
    array_position(option_order, 1::SMALLINT) IS NOT NULL AND
    array_position(option_order, 2::SMALLINT) IS NOT NULL AND
    array_position(option_order, 3::SMALLINT) IS NOT NULL
  );

-- Attempts from migration 003 do not store their displayed option snapshot.
-- Abandon every legacy open attempt so none can resume against the new question
-- format. Submitted historical scores and timestamps remain unchanged.
ALTER TABLE dataquest.dq_quiz_attempts DROP CONSTRAINT IF EXISTS dq_quiz_attempts_status_check;
ALTER TABLE dataquest.dq_quiz_attempts DROP CONSTRAINT IF EXISTS dq_quiz_attempt_submission_consistent;
ALTER TABLE dataquest.dq_quiz_attempts
  ADD CONSTRAINT dq_quiz_attempts_status_check CHECK (status IN ('in_progress', 'submitted', 'abandoned'));
ALTER TABLE dataquest.dq_quiz_attempts
  ADD CONSTRAINT dq_quiz_attempt_submission_consistent CHECK (
    (status = 'in_progress' AND score IS NULL AND submitted_at IS NULL) OR
    (status = 'submitted' AND score IS NOT NULL AND submitted_at IS NOT NULL) OR
    (status = 'abandoned' AND score IS NULL AND submitted_at IS NULL)
  );

UPDATE dataquest.dq_quiz_attempts AS attempt
SET status = 'abandoned'
WHERE attempt.status = 'in_progress';

CREATE UNIQUE INDEX IF NOT EXISTS dq_quiz_attempts_one_active_per_learner_day
  ON dataquest.dq_quiz_attempts (learner_id, day_number)
  WHERE status = 'in_progress';

CREATE OR REPLACE FUNCTION dataquest.enforce_quiz_attempt_submission_complete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status = 'submitted' AND (OLD.status <> 'submitted' OR NEW.score IS DISTINCT FROM OLD.score OR NEW.total_questions IS DISTINCT FROM OLD.total_questions) THEN
    IF (SELECT count(*) FROM dataquest.dq_quiz_attempt_questions WHERE attempt_id = NEW.id) <> NEW.total_questions
       OR (SELECT count(*) FROM dataquest.dq_quiz_attempt_questions WHERE attempt_id = NEW.id AND submitted_option_index IS NOT NULL) <> NEW.total_questions
       OR (SELECT count(*) FROM dataquest.dq_quiz_attempt_questions WHERE attempt_id = NEW.id AND submitted_option_index = correct_option_index) <> NEW.score THEN
      RAISE EXCEPTION 'Quiz attempt cannot be submitted until all answers are saved';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS dq_quiz_attempt_submission_complete ON dataquest.dq_quiz_attempts;
CREATE TRIGGER dq_quiz_attempt_submission_complete
  BEFORE UPDATE OF status, score, total_questions ON dataquest.dq_quiz_attempts
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_quiz_attempt_submission_complete();

CREATE OR REPLACE FUNCTION dataquest.prevent_submitted_quiz_answer_changes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  parent_status TEXT;
  target_attempt UUID;
BEGIN
  IF TG_OP = 'UPDATE' AND (
    NEW.attempt_id IS DISTINCT FROM OLD.attempt_id OR
    NEW.question_id IS DISTINCT FROM OLD.question_id OR
    NEW.correct_option_index IS DISTINCT FROM OLD.correct_option_index OR
    NEW.option_order IS DISTINCT FROM OLD.option_order
  ) THEN
    RAISE EXCEPTION 'Quiz question identity and answer key are immutable';
  END IF;
  target_attempt := CASE WHEN TG_OP = 'INSERT' THEN NEW.attempt_id ELSE OLD.attempt_id END;
  SELECT status INTO parent_status FROM dataquest.dq_quiz_attempts WHERE id = target_attempt;
  IF TG_OP = 'DELETE' THEN
    -- An FK cascade invokes this nested trigger after deleting its parent.
    -- Direct answer-row deletes run at depth 1 and are rejected.
    IF parent_status = 'submitted' AND pg_trigger_depth() <= 1 THEN
      RAISE EXCEPTION 'Submitted quiz answers cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;
  IF parent_status = 'submitted' THEN
    RAISE EXCEPTION 'Submitted quiz answers are immutable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS dq_quiz_answers_immutable_after_submit ON dataquest.dq_quiz_attempt_questions;
CREATE TRIGGER dq_quiz_answers_immutable_after_submit
  BEFORE INSERT OR UPDATE OR DELETE ON dataquest.dq_quiz_attempt_questions
  FOR EACH ROW EXECUTE FUNCTION dataquest.prevent_submitted_quiz_answer_changes();
