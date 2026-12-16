-- Add per-user lastReadAt for independent room & chat unread tracking,
-- plus composite indexes for fast cursor-based conversation pagination and unread queries.

ALTER TABLE public."conversationUserStates"
  ADD COLUMN IF NOT EXISTS "lastReadAt" double precision;

CREATE INDEX IF NOT EXISTS "idx_messages_conv_created_at"
  ON public."messages" ("conversationId", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS "idx_conversations_updated_at_id"
  ON public."conversations" ("updatedAt" DESC, "_id" DESC);
