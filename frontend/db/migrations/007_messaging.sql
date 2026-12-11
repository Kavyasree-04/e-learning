BEGIN;

-- Coordinate with assignment writers so the backfill and its insert trigger form one boundary.
-- This lock permits reads while briefly waiting for and blocking assignment writes.
LOCK TABLE dataquest.dq_mentor_learner_assignments IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE IF NOT EXISTS dataquest.dq_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_at TIMESTAMPTZ,
  CONSTRAINT dq_conversation_assignment_unique UNIQUE (assignment_id),
  CONSTRAINT dq_conversation_assignment_fk FOREIGN KEY (assignment_id)
    REFERENCES dataquest.dq_mentor_learner_assignments(id) ON DELETE RESTRICT
);

-- Preserve one conversation for every current and future assignment.
INSERT INTO dataquest.dq_conversations (assignment_id)
SELECT id FROM dataquest.dq_mentor_learner_assignments
ON CONFLICT (assignment_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS dataquest.dq_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL,
  sender_id UUID NOT NULL,
  recipient_id UUID NOT NULL,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('student','mentor')),
  client_message_id UUID NOT NULL,
  content TEXT NOT NULL CHECK (length(btrim(content)) BETWEEN 1 AND 4000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ,
  CONSTRAINT dq_message_sender_recipient_distinct CHECK (sender_id <> recipient_id),
  CONSTRAINT dq_message_read_timestamp_valid CHECK (read_at IS NULL OR read_at >= created_at),
  CONSTRAINT dq_message_idempotency_unique UNIQUE (conversation_id,sender_id,client_message_id),
  CONSTRAINT dq_message_conversation_fk FOREIGN KEY (conversation_id)
    REFERENCES dataquest.dq_conversations(id) ON DELETE RESTRICT,
  CONSTRAINT dq_message_sender_fk FOREIGN KEY (sender_id)
    REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT,
  CONSTRAINT dq_message_recipient_fk FOREIGN KEY (recipient_id)
    REFERENCES dataquest.dq_learners(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS dq_messages_conversation_history_idx
  ON dataquest.dq_messages (conversation_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS dq_messages_recipient_unread_idx
  ON dataquest.dq_messages (recipient_id,conversation_id,created_at DESC)
  WHERE read_at IS NULL;

CREATE OR REPLACE FUNCTION dataquest.create_assignment_conversation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO dataquest.dq_conversations (assignment_id) VALUES (NEW.id)
  ON CONFLICT (assignment_id) DO NOTHING;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_assignment_create_conversation ON dataquest.dq_mentor_learner_assignments;
CREATE TRIGGER dq_assignment_create_conversation
  AFTER INSERT ON dataquest.dq_mentor_learner_assignments
  FOR EACH ROW EXECUTE FUNCTION dataquest.create_assignment_conversation();

CREATE OR REPLACE FUNCTION dataquest.enforce_message_assignment_participants()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  assignment_mentor UUID;
  assignment_learner UUID;
  actual_mentor_role TEXT;
  actual_learner_role TEXT;
BEGIN
  SELECT a.mentor_id,a.learner_id,m.role,l.role
    INTO assignment_mentor,assignment_learner,actual_mentor_role,actual_learner_role
  FROM dataquest.dq_conversations c
  JOIN dataquest.dq_mentor_learner_assignments a ON a.id=c.assignment_id
  JOIN dataquest.dq_learners m ON m.id=a.mentor_id
  JOIN dataquest.dq_learners l ON l.id=a.learner_id
  WHERE c.id=NEW.conversation_id;
  IF NOT FOUND OR actual_mentor_role <> 'mentor' OR actual_learner_role <> 'student'
     OR NOT (
       (NEW.sender_id=assignment_mentor AND NEW.sender_role='mentor' AND NEW.recipient_id=assignment_learner) OR
       (NEW.sender_id=assignment_learner AND NEW.sender_role='student' AND NEW.recipient_id=assignment_mentor)
     ) THEN
    RAISE EXCEPTION 'Message participants must belong to the assigned conversation';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_message_assignment_participants ON dataquest.dq_messages;
CREATE TRIGGER dq_message_assignment_participants
  BEFORE INSERT ON dataquest.dq_messages
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_message_assignment_participants();

CREATE OR REPLACE FUNCTION dataquest.preserve_message_history()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'Messages are retained';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
     OR NEW.sender_id IS DISTINCT FROM OLD.sender_id OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
     OR NEW.sender_role IS DISTINCT FROM OLD.sender_role OR NEW.client_message_id IS DISTINCT FROM OLD.client_message_id
     OR NEW.content IS DISTINCT FROM OLD.content OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Message history is immutable';
  END IF;
  IF OLD.read_at IS NOT NULL AND NEW.read_at IS DISTINCT FROM OLD.read_at THEN
    RAISE EXCEPTION 'Message read time cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_message_history_guard ON dataquest.dq_messages;
CREATE TRIGGER dq_message_history_guard
  BEFORE UPDATE OR DELETE ON dataquest.dq_messages
  FOR EACH ROW EXECUTE FUNCTION dataquest.preserve_message_history();

COMMIT;
