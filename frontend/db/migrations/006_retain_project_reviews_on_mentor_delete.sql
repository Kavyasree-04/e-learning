-- Preserve mentor attribution and review history by rejecting hard deletion
-- of a mentor while their project reviews remain.
ALTER TABLE dataquest.dq_project_reviews
  DROP CONSTRAINT IF EXISTS dq_project_reviews_mentor_id_fkey,
  DROP CONSTRAINT IF EXISTS dq_project_reviews_mentor_id_restrict_fk,
  ADD CONSTRAINT dq_project_reviews_mentor_id_restrict_fk
  FOREIGN KEY (mentor_id)
  REFERENCES dataquest.dq_learners(id)
  ON DELETE RESTRICT;
