-- Lalao Cycles: Persistent Cycle Settings, Audio Library, and Creative Elements
-- Safe, idempotent migration preserving all existing cycleStories records.

ALTER TABLE public."cycleStories"
  ADD COLUMN IF NOT EXISTS "audioId" text,
  ADD COLUMN IF NOT EXISTS "audioUrl" text,
  ADD COLUMN IF NOT EXISTS "audioTitle" text,
  ADD COLUMN IF NOT EXISTS "creativeElements" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "publishingIdentity" text NOT NULL DEFAULT 'personal',
  ADD COLUMN IF NOT EXISTS "linkForLinkEnabled" boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public."cyclePreferences" (
  "_id" text PRIMARY KEY,
  "userId" text NOT NULL UNIQUE REFERENCES public."users"("_id") ON DELETE CASCADE,
  "defaultAudience" text NOT NULL DEFAULT 'everyone' CHECK ("defaultAudience" IN ('everyone', 'close_friends', 'my_contacts', 'selected_users')),
  "selectedUserIds" text[] NOT NULL DEFAULT '{}',
  "excludedUserIds" text[] NOT NULL DEFAULT '{}',
  "allowComments" boolean NOT NULL DEFAULT true,
  "postToProfile" boolean NOT NULL DEFAULT true,
  "linkForLinkEnabled" boolean NOT NULL DEFAULT false,
  "publishingIdentity" text NOT NULL DEFAULT 'personal',
  "updatedAt" bigint NOT NULL
);

ALTER TABLE public."cyclePreferences" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cycle_preferences_service_role_all" ON public."cyclePreferences";
CREATE POLICY "cycle_preferences_service_role_all"
  ON public."cyclePreferences"
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

GRANT ALL ON TABLE public."cyclePreferences" TO service_role;

CREATE TABLE IF NOT EXISTS public."cycleAudioLibrary" (
  "_id" text PRIMARY KEY,
  "title" text NOT NULL,
  "creatorId" text NOT NULL REFERENCES public."users"("_id") ON DELETE CASCADE,
  "creatorName" text NOT NULL,
  "audioUrl" text NOT NULL,
  "durationSeconds" integer NOT NULL DEFAULT 0,
  "isPublic" boolean NOT NULL DEFAULT true,
  "usageCount" integer NOT NULL DEFAULT 1,
  "createdAt" bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS "cycle_audio_library_public_created_idx"
  ON public."cycleAudioLibrary" ("isPublic", "createdAt" DESC);

ALTER TABLE public."cycleAudioLibrary" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cycle_audio_library_service_role_all" ON public."cycleAudioLibrary";
CREATE POLICY "cycle_audio_library_service_role_all"
  ON public."cycleAudioLibrary"
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

GRANT ALL ON TABLE public."cycleAudioLibrary" TO service_role;
