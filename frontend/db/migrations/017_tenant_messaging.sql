BEGIN;

-- Serialize tenant assignment/conversation creation with the backfill. The
-- migration is transactional so assignment inserts resume through the new
-- conversation trigger only after tenant keys and constraints are installed.
LOCK TABLE dataquest.dq_mentor_learner_assignments IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE dataquest.dq_conversations
  ADD COLUMN IF NOT EXISTS organization_id UUID,
  ADD COLUMN IF NOT EXISTS mentor_membership_id UUID,
  ADD COLUMN IF NOT EXISTS learner_membership_id UUID,
  ADD COLUMN IF NOT EXISTS mentor_id UUID,
  ADD COLUMN IF NOT EXISTS learner_id UUID;
ALTER TABLE dataquest.dq_messages
  ADD COLUMN IF NOT EXISTS organization_id UUID,
  ADD COLUMN IF NOT EXISTS mentor_membership_id UUID,
  ADD COLUMN IF NOT EXISTS learner_membership_id UUID,
  ADD COLUMN IF NOT EXISTS sender_membership_id UUID,
  ADD COLUMN IF NOT EXISTS recipient_membership_id UUID;

-- Tenant assignments have an authoritative composite identity from migration
-- 015. Existing legacy rows remain completely NULL-scoped.
INSERT INTO dataquest.dq_conversations (assignment_id)
SELECT id FROM dataquest.dq_mentor_learner_assignments
ON CONFLICT (assignment_id) DO NOTHING;

UPDATE dataquest.dq_conversations c
   SET organization_id=a.organization_id,
       mentor_membership_id=a.mentor_membership_id,
       learner_membership_id=a.learner_membership_id,
       mentor_id=a.mentor_id,
       learner_id=a.learner_id
  FROM dataquest.dq_mentor_learner_assignments a
 WHERE a.id=c.assignment_id AND a.organization_id IS NOT NULL
   AND c.organization_id IS NULL;

UPDATE dataquest.dq_messages m
   SET organization_id=c.organization_id,
       mentor_membership_id=c.mentor_membership_id,
       learner_membership_id=c.learner_membership_id,
       sender_membership_id=CASE WHEN m.sender_role='mentor' THEN c.mentor_membership_id ELSE c.learner_membership_id END,
       recipient_membership_id=CASE WHEN m.sender_role='mentor' THEN c.learner_membership_id ELSE c.mentor_membership_id END
  FROM dataquest.dq_conversations c
 WHERE c.id=m.conversation_id AND c.organization_id IS NOT NULL
   AND m.organization_id IS NULL;

ALTER TABLE dataquest.dq_conversations
  ADD CONSTRAINT dq_conversation_tenant_fields_together CHECK (
    (organization_id IS NULL AND mentor_membership_id IS NULL AND learner_membership_id IS NULL
      AND mentor_id IS NULL AND learner_id IS NULL) OR
    (organization_id IS NOT NULL AND mentor_membership_id IS NOT NULL AND learner_membership_id IS NOT NULL
      AND mentor_id IS NOT NULL AND learner_id IS NOT NULL)
  );
ALTER TABLE dataquest.dq_messages
  ADD CONSTRAINT dq_message_tenant_fields_together CHECK (
    (organization_id IS NULL AND mentor_membership_id IS NULL AND learner_membership_id IS NULL
      AND sender_membership_id IS NULL AND recipient_membership_id IS NULL) OR
    (organization_id IS NOT NULL AND mentor_membership_id IS NOT NULL AND learner_membership_id IS NOT NULL
      AND sender_membership_id IS NOT NULL AND recipient_membership_id IS NOT NULL)
  );

CREATE UNIQUE INDEX IF NOT EXISTS dq_conversations_tenant_identity_unique
  ON dataquest.dq_conversations (id, organization_id, mentor_membership_id, learner_membership_id, assignment_id, mentor_id, learner_id);
CREATE UNIQUE INDEX IF NOT EXISTS dq_conversations_tenant_message_fk_unique
  ON dataquest.dq_conversations (id, organization_id, mentor_membership_id, learner_membership_id);
ALTER TABLE dataquest.dq_conversations
  ADD CONSTRAINT dq_conversation_tenant_assignment_fk
    FOREIGN KEY (assignment_id, organization_id, mentor_membership_id, learner_membership_id, mentor_id, learner_id)
    REFERENCES dataquest.dq_mentor_learner_assignments
      (id, organization_id, mentor_membership_id, learner_membership_id, mentor_id, learner_id)
    ON DELETE RESTRICT;
ALTER TABLE dataquest.dq_messages
  ADD CONSTRAINT dq_message_tenant_conversation_fk
    FOREIGN KEY (conversation_id, organization_id, mentor_membership_id, learner_membership_id)
    REFERENCES dataquest.dq_conversations (id, organization_id, mentor_membership_id, learner_membership_id)
    ON DELETE RESTRICT,
  ADD CONSTRAINT dq_message_sender_membership_fk
    FOREIGN KEY (sender_membership_id, organization_id, sender_id)
    REFERENCES dataquest.dq_organization_memberships (id, organization_id, learner_id)
    ON DELETE RESTRICT,
  ADD CONSTRAINT dq_message_recipient_membership_fk
    FOREIGN KEY (recipient_membership_id, organization_id, recipient_id)
    REFERENCES dataquest.dq_organization_memberships (id, organization_id, learner_id)
    ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS dq_conversations_tenant_mentor_recent_idx
  ON dataquest.dq_conversations (organization_id, mentor_membership_id, last_message_at DESC)
  WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dq_conversations_tenant_learner_recent_idx
  ON dataquest.dq_conversations (organization_id, learner_membership_id, last_message_at DESC)
  WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dq_messages_tenant_thread_history_idx
  ON dataquest.dq_messages (conversation_id, organization_id, mentor_membership_id, learner_membership_id, created_at DESC, id DESC)
  WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dq_messages_tenant_recipient_unread_idx
  ON dataquest.dq_messages (organization_id, recipient_membership_id, recipient_id, conversation_id, created_at DESC)
  WHERE organization_id IS NOT NULL AND read_at IS NULL;

CREATE OR REPLACE FUNCTION dataquest.enforce_conversation_assignment_identity()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  assignment_org UUID;
  assignment_mentor_membership UUID;
  assignment_learner_membership UUID;
  assignment_mentor UUID;
  assignment_learner UUID;
BEGIN
  IF TG_OP='UPDATE' AND (
    NEW.assignment_id IS DISTINCT FROM OLD.assignment_id OR
    NEW.organization_id IS DISTINCT FROM OLD.organization_id OR
    NEW.mentor_membership_id IS DISTINCT FROM OLD.mentor_membership_id OR
    NEW.learner_membership_id IS DISTINCT FROM OLD.learner_membership_id OR
    NEW.mentor_id IS DISTINCT FROM OLD.mentor_id OR
    NEW.learner_id IS DISTINCT FROM OLD.learner_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Conversation ownership is immutable';
  END IF;

  SELECT organization_id, mentor_membership_id, learner_membership_id, mentor_id, learner_id
    INTO assignment_org, assignment_mentor_membership, assignment_learner_membership, assignment_mentor, assignment_learner
    FROM dataquest.dq_mentor_learner_assignments WHERE id=NEW.assignment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'Conversation assignment not found';
  END IF;
  IF NEW.organization_id IS DISTINCT FROM assignment_org OR
     NEW.mentor_membership_id IS DISTINCT FROM assignment_mentor_membership OR
     NEW.learner_membership_id IS DISTINCT FROM assignment_learner_membership OR
     NEW.mentor_id IS DISTINCT FROM assignment_mentor OR NEW.learner_id IS DISTINCT FROM assignment_learner THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Conversation must match its assignment';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS dq_conversation_assignment_identity_guard ON dataquest.dq_conversations;
CREATE TRIGGER dq_conversation_assignment_identity_guard
  BEFORE INSERT OR UPDATE ON dataquest.dq_conversations
  FOR EACH ROW EXECUTE FUNCTION dataquest.enforce_conversation_assignment_identity();

CREATE OR REPLACE FUNCTION dataquest.create_assignment_conversation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO dataquest.dq_conversations
    (assignment_id, organization_id, mentor_membership_id, learner_membership_id, mentor_id, learner_id)
  VALUES
    (NEW.id, NEW.organization_id, NEW.mentor_membership_id, NEW.learner_membership_id, NEW.mentor_id, NEW.learner_id)
  ON CONFLICT (assignment_id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION dataquest.enforce_message_assignment_participants()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  assignment_org UUID;
  mentor_membership UUID;
  learner_membership UUID;
  assignment_mentor UUID;
  assignment_learner UUID;
  mentor_role TEXT;
  learner_role TEXT;
  mentor_membership_role TEXT;
  learner_membership_role TEXT;
  mentor_status TEXT;
  learner_status TEXT;
  organization_status TEXT;
  mentor_account_status TEXT;
  learner_account_status TEXT;
BEGIN
  SELECT c.organization_id,c.mentor_membership_id,c.learner_membership_id,c.mentor_id,c.learner_id,
         o.status,mentor.role,learner.role,mm.role,lm.role,mm.status,lm.status,mentor.account_status,learner.account_status
    INTO assignment_org,mentor_membership,learner_membership,assignment_mentor,assignment_learner,
         organization_status,mentor_role,learner_role,mentor_membership_role,learner_membership_role,
         mentor_status,learner_status,mentor_account_status,learner_account_status
  FROM dataquest.dq_conversations c
  JOIN dataquest.dq_mentor_learner_assignments a ON a.id=c.assignment_id
  JOIN dataquest.dq_learners mentor ON mentor.id=a.mentor_id
  JOIN dataquest.dq_learners learner ON learner.id=a.learner_id
  LEFT JOIN dataquest.dq_organizations o ON o.id=a.organization_id
  LEFT JOIN dataquest.dq_organization_memberships mm ON mm.id=a.mentor_membership_id
    AND mm.organization_id=a.organization_id AND mm.learner_id=a.mentor_id
  LEFT JOIN dataquest.dq_organization_memberships lm ON lm.id=a.learner_membership_id
    AND lm.organization_id=a.organization_id AND lm.learner_id=a.learner_id
  WHERE c.id=NEW.conversation_id
  FOR SHARE OF c,a,mentor,learner;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'Conversation not found';
  END IF;

  IF assignment_org IS NULL THEN
    IF NEW.organization_id IS NOT NULL OR NEW.mentor_membership_id IS NOT NULL OR NEW.learner_membership_id IS NOT NULL
       OR NEW.sender_membership_id IS NOT NULL OR NEW.recipient_membership_id IS NOT NULL
       OR mentor_role IS DISTINCT FROM 'mentor' OR learner_role IS DISTINCT FROM 'student'
       OR NOT ((NEW.sender_id=assignment_mentor AND NEW.sender_role='mentor' AND NEW.recipient_id=assignment_learner)
            OR (NEW.sender_id=assignment_learner AND NEW.sender_role='student' AND NEW.recipient_id=assignment_mentor)) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Message participants must belong to the assigned conversation';
    END IF;
    RETURN NEW;
  END IF;

  SELECT o.status,mm.role,lm.role,mm.status,lm.status
    INTO organization_status,mentor_membership_role,learner_membership_role,mentor_status,learner_status
  FROM dataquest.dq_mentor_learner_assignments a
  JOIN dataquest.dq_organizations o ON o.id=a.organization_id
  JOIN dataquest.dq_organization_memberships mm ON mm.id=a.mentor_membership_id
    AND mm.organization_id=a.organization_id AND mm.learner_id=a.mentor_id
  JOIN dataquest.dq_organization_memberships lm ON lm.id=a.learner_membership_id
    AND lm.organization_id=a.organization_id AND lm.learner_id=a.learner_id
  WHERE a.id=(SELECT assignment_id FROM dataquest.dq_conversations WHERE id=NEW.conversation_id)
  FOR SHARE OF o,mm,lm;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Message requires an active organization assignment';
  END IF;

  IF NEW.organization_id IS DISTINCT FROM assignment_org OR
     NEW.mentor_membership_id IS DISTINCT FROM mentor_membership OR
     NEW.learner_membership_id IS DISTINCT FROM learner_membership OR
     organization_status IS DISTINCT FROM 'approved' OR mentor_membership_role IS DISTINCT FROM 'mentor'
     OR learner_membership_role IS DISTINCT FROM 'student' OR mentor_status IS DISTINCT FROM 'active'
     OR learner_status IS DISTINCT FROM 'active' OR mentor_account_status IS DISTINCT FROM 'active'
     OR learner_account_status IS DISTINCT FROM 'active' OR
     NOT ((NEW.sender_id=assignment_mentor AND NEW.sender_role='mentor' AND NEW.sender_membership_id=mentor_membership
           AND NEW.recipient_id=assignment_learner AND NEW.recipient_membership_id=learner_membership) OR
          (NEW.sender_id=assignment_learner AND NEW.sender_role='student' AND NEW.sender_membership_id=learner_membership
           AND NEW.recipient_id=assignment_mentor AND NEW.recipient_membership_id=mentor_membership)) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Message participants must belong to the active organization assignment';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION dataquest.preserve_message_history()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Messages are retained';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
     OR NEW.sender_id IS DISTINCT FROM OLD.sender_id OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
     OR NEW.sender_role IS DISTINCT FROM OLD.sender_role OR NEW.client_message_id IS DISTINCT FROM OLD.client_message_id
     OR NEW.content IS DISTINCT FROM OLD.content OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.mentor_membership_id IS DISTINCT FROM OLD.mentor_membership_id
     OR NEW.learner_membership_id IS DISTINCT FROM OLD.learner_membership_id
     OR NEW.sender_membership_id IS DISTINCT FROM OLD.sender_membership_id
     OR NEW.recipient_membership_id IS DISTINCT FROM OLD.recipient_membership_id THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Message history is immutable';
  END IF;
  IF OLD.read_at IS NOT NULL AND NEW.read_at IS DISTINCT FROM OLD.read_at THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Message read time cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
