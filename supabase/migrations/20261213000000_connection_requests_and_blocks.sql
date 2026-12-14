-- Lalao Connection-First Messaging: connectionRequests & userBlocks
-- Safe, idempotent migration preserving all existing conversations and message history.

CREATE TABLE IF NOT EXISTS public."connectionRequests" (
  "_id" text PRIMARY KEY,
  "senderId" text NOT NULL REFERENCES public."users"("_id") ON DELETE CASCADE,
  "receiverId" text NOT NULL REFERENCES public."users"("_id") ON DELETE CASCADE,
  "status" text NOT NULL CHECK ("status" IN ('pending', 'accepted', 'declined')),
  "createdAt" bigint NOT NULL,
  "updatedAt" bigint NOT NULL,
  CONSTRAINT "connection_requests_no_self_request" CHECK ("senderId" <> "receiverId")
);

-- Prevent duplicate pending requests between the same pair of users in either direction
CREATE UNIQUE INDEX IF NOT EXISTS "connection_requests_unique_pending_pair_idx"
  ON public."connectionRequests" (
    LEAST("senderId", "receiverId"),
    GREATEST("senderId", "receiverId")
  )
  WHERE "status" = 'pending';

CREATE INDEX IF NOT EXISTS "connection_requests_receiver_status_idx"
  ON public."connectionRequests" ("receiverId", "status", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS "connection_requests_sender_status_idx"
  ON public."connectionRequests" ("senderId", "status", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS "connection_requests_pair_status_idx"
  ON public."connectionRequests" (
    LEAST("senderId", "receiverId"),
    GREATEST("senderId", "receiverId"),
    "status"
  );

ALTER TABLE public."connectionRequests" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "connection_requests_service_role_all" ON public."connectionRequests";
CREATE POLICY "connection_requests_service_role_all"
  ON public."connectionRequests"
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public."userBlocks" (
  "_id" text PRIMARY KEY,
  "blockerId" text NOT NULL REFERENCES public."users"("_id") ON DELETE CASCADE,
  "blockedId" text NOT NULL REFERENCES public."users"("_id") ON DELETE CASCADE,
  "createdAt" bigint NOT NULL,
  CONSTRAINT "user_blocks_no_self_block" CHECK ("blockerId" <> "blockedId")
);

CREATE UNIQUE INDEX IF NOT EXISTS "user_blocks_unique_pair_idx"
  ON public."userBlocks" ("blockerId", "blockedId");

CREATE INDEX IF NOT EXISTS "user_blocks_blocked_idx"
  ON public."userBlocks" ("blockedId");

ALTER TABLE public."userBlocks" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_blocks_service_role_all" ON public."userBlocks";
CREATE POLICY "user_blocks_service_role_all"
  ON public."userBlocks"
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

GRANT ALL ON TABLE public."connectionRequests" TO service_role;
GRANT ALL ON TABLE public."userBlocks" TO service_role;
