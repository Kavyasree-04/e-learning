-- Version 002: indexes for current mentor queries and learner foreign-key operations.
-- dq_day_progress and dq_xp_awards already have learner-leading unique indexes.

-- Supports password-reset session revocation and learner deletion cascades.
CREATE INDEX IF NOT EXISTS dq_auth_sessions_learner_idx
  ON dataquest.dq_auth_sessions (learner_id);

-- Supports learner deletion cascades for reset-token records.
CREATE INDEX IF NOT EXISTS dq_password_resets_learner_idx
  ON dataquest.dq_password_resets (learner_id);

-- Supports learner deletion cascades for mentor notes.
CREATE INDEX IF NOT EXISTS dq_mentor_notes_learner_idx
  ON dataquest.dq_mentor_notes (learner_id);

-- Supports the active-student mentor list ordered by most recent activity.
CREATE INDEX IF NOT EXISTS dq_learners_active_students_last_active_idx
  ON dataquest.dq_learners (last_active_at DESC)
  WHERE role = 'student' AND account_status = 'active';

-- Supports the pending-student mentor list ordered by request creation time.
CREATE INDEX IF NOT EXISTS dq_learners_pending_students_created_idx
  ON dataquest.dq_learners (created_at ASC)
  WHERE role = 'student' AND account_status = 'pending';
