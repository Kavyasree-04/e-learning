CREATE TABLE IF NOT EXISTS dataquest.dq_mentor_learner_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mentor_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  learner_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dq_mentor_assignment_distinct_users CHECK (mentor_id <> learner_id),
  CONSTRAINT dq_mentor_assignment_unique UNIQUE (mentor_id, learner_id)
);
CREATE INDEX IF NOT EXISTS dq_mentor_assignments_learner_idx
  ON dataquest.dq_mentor_learner_assignments (learner_id, mentor_id);

CREATE TABLE IF NOT EXISTS dataquest.dq_project_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  project_day INTEGER NOT NULL CHECK (project_day BETWEEN 1 AND 90),
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'changes_requested', 'approved', 'rejected')),
  current_version INTEGER NOT NULL DEFAULT 1 CHECK (current_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dq_project_submission_per_learner UNIQUE (learner_id, project_day)
);
CREATE INDEX IF NOT EXISTS dq_project_submissions_status_updated_idx
  ON dataquest.dq_project_submissions (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS dq_project_submissions_learner_updated_idx
  ON dataquest.dq_project_submissions (learner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS dataquest.dq_project_submission_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES dataquest.dq_project_submissions(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  description TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 10000),
  github_url TEXT NOT NULL CHECK (github_url ~ '^https://github\.com/[^/?#]+/[^/?#]+$'),
  demo_url TEXT CHECK (demo_url IS NULL OR (length(demo_url) <= 2048 AND demo_url ~ '^https://[^[:space:]]+$')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dq_project_submission_version_unique UNIQUE (submission_id, version_number),
  CONSTRAINT dq_project_submission_version_id_unique UNIQUE (submission_id, id)
);
CREATE INDEX IF NOT EXISTS dq_project_submission_versions_submitted_idx
  ON dataquest.dq_project_submission_versions (submission_id, submitted_at DESC);

ALTER TABLE dataquest.dq_project_submissions
  DROP CONSTRAINT IF EXISTS dq_project_submission_current_version_fk;
ALTER TABLE dataquest.dq_project_submissions
  ADD CONSTRAINT dq_project_submission_current_version_fk
  FOREIGN KEY (id, current_version)
  REFERENCES dataquest.dq_project_submission_versions (submission_id, version_number)
  DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE IF NOT EXISTS dataquest.dq_project_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES dataquest.dq_project_submissions(id) ON DELETE CASCADE,
  submission_version_id UUID NOT NULL,
  mentor_id UUID NOT NULL REFERENCES dataquest.dq_learners(id) ON DELETE CASCADE,
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'changes_requested', 'rejected')),
  comments TEXT NOT NULL CHECK (length(comments) BETWEEN 1 AND 5000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dq_project_review_version_submission_fk
    FOREIGN KEY (submission_id, submission_version_id)
    REFERENCES dataquest.dq_project_submission_versions (submission_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS dq_project_reviews_submission_history_idx
  ON dataquest.dq_project_reviews (submission_id, created_at DESC);
CREATE INDEX IF NOT EXISTS dq_project_reviews_mentor_idx
  ON dataquest.dq_project_reviews (mentor_id, created_at DESC);

CREATE OR REPLACE FUNCTION dataquest.enforce_project_assignment_roles()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM dataquest.dq_learners WHERE id = NEW.mentor_id AND role = 'mentor')
     OR NOT EXISTS (SELECT 1 FROM dataquest.dq_learners WHERE id = NEW.learner_id AND role = 'student' AND account_status = 'active') THEN
    RAISE EXCEPTION 'Project assignments require a mentor and a student';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_mentor_assignment_roles ON dataquest.dq_mentor_learner_assignments;
CREATE TRIGGER dq_mentor_assignment_roles
  BEFORE INSERT OR UPDATE OF mentor_id, learner_id ON dataquest.dq_mentor_learner_assignments
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_project_assignment_roles();

CREATE OR REPLACE FUNCTION dataquest.enforce_project_review_authorization()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE submission_learner UUID;
BEGIN
  SELECT learner_id INTO submission_learner FROM dataquest.dq_project_submissions WHERE id = NEW.submission_id;
  IF NOT EXISTS (
    SELECT 1 FROM dataquest.dq_mentor_learner_assignments a
    JOIN dataquest.dq_learners m ON m.id = a.mentor_id AND m.role = 'mentor'
    JOIN dataquest.dq_learners l ON l.id = a.learner_id AND l.role = 'student' AND l.account_status = 'active'
    WHERE a.mentor_id = NEW.mentor_id AND a.learner_id = submission_learner
  ) THEN
    RAISE EXCEPTION 'Mentor is not assigned to this learner';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_project_review_assignment_guard ON dataquest.dq_project_reviews;
CREATE TRIGGER dq_project_review_assignment_guard
  BEFORE INSERT OR UPDATE OF submission_id, submission_version_id, mentor_id
  ON dataquest.dq_project_reviews
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_project_review_authorization();

CREATE OR REPLACE FUNCTION dataquest.enforce_project_current_version()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.current_version <> OLD.current_version AND NEW.current_version <> OLD.current_version + 1 THEN
    RAISE EXCEPTION 'Project version must advance one version at a time';
  END IF;
  IF NEW.current_version > OLD.current_version AND OLD.status <> 'changes_requested' THEN
    RAISE EXCEPTION 'Project resubmission requires changes to be requested';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_project_submission_version_guard ON dataquest.dq_project_submissions;
CREATE TRIGGER dq_project_submission_version_guard
  BEFORE UPDATE OF current_version ON dataquest.dq_project_submissions
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_project_current_version();
