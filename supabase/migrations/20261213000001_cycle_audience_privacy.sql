-- Lalao Cycles: Audience, Privacy, Exclusions, Comments & Close Friends
-- Safe, idempotent migration preserving all existing cycleStories records.

ALTER TABLE public."cycleStories"
  ADD COLUMN IF NOT EXISTS "allowedUserIds" text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS "excludedUserIds" text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS "allowComments" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "postToProfile" boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "linkUrl" text;

CREATE TABLE IF NOT EXISTS public."closeFriends" (
  "_id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES public."users"("_id") ON DELETE CASCADE,
  "friendId" text NOT NULL REFERENCES public."users"("_id") ON DELETE CASCADE,
  "createdAt" bigint NOT NULL,
  CONSTRAINT "close_friends_no_self" CHECK ("userId" <> "friendId")
);

CREATE UNIQUE INDEX IF NOT EXISTS "close_friends_unique_pair_idx"
  ON public."closeFriends" ("userId", "friendId");

ALTER TABLE public."closeFriends" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "close_friends_service_role_all" ON public."closeFriends";
CREATE POLICY "close_friends_service_role_all"
  ON public."closeFriends"
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

GRANT ALL ON TABLE public."closeFriends" TO service_role;
