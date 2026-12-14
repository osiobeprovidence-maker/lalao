-- Lalao Cycle Editor: User-Managed Sticker Packs & Collections
-- Safe, idempotent migration. Stickers are image assets (PNG, WebP, GIF), completely separate from Unicode Emojis.

CREATE TABLE IF NOT EXISTS public."userStickers" (
  "_id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES public."users"("_id") ON DELETE CASCADE,
  "collectionName" text NOT NULL DEFAULT 'My Stickers',
  "title" text NOT NULL DEFAULT 'Sticker',
  "imageUrl" text NOT NULL,
  "mimeType" text NOT NULL DEFAULT 'image/png',
  "createdAt" bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS "user_stickers_user_created_idx"
  ON public."userStickers" ("userId", "createdAt" DESC);

ALTER TABLE public."userStickers" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_stickers_service_role_all" ON public."userStickers";
CREATE POLICY "user_stickers_service_role_all"
  ON public."userStickers"
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

GRANT ALL ON TABLE public."userStickers" TO service_role;
