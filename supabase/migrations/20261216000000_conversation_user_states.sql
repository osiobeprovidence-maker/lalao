-- Per-user conversation management state: Delete Chat boundary, Archive, Pin, Mute, Mark as Unread.
-- Deleting a chat sets deletedAt for ONLY the acting user; messages and the other participant's
-- conversation history are never modified or deleted.

CREATE TABLE IF NOT EXISTS public."conversationUserStates" (
  "_id" text PRIMARY KEY,
  "conversationId" text NOT NULL,
  "userId" text NOT NULL,
  "deletedAt" double precision,
  "archivedAt" double precision,
  "pinnedAt" double precision,
  "mutedUntil" double precision,
  "markedUnread" boolean NOT NULL DEFAULT false,
  "updatedAt" double precision NOT NULL,
  CONSTRAINT "conversationUserStates_conv_user_unique" UNIQUE ("conversationId", "userId")
);

CREATE INDEX IF NOT EXISTS "idx_conversation_user_states_user"
  ON public."conversationUserStates" ("userId");

CREATE INDEX IF NOT EXISTS "idx_conversation_user_states_conv"
  ON public."conversationUserStates" ("conversationId");

ALTER TABLE public."conversationUserStates" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."conversationUserStates" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."conversationUserStates" TO service_role;
