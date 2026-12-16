-- Per-conversation shared wallpaper (visible to both participants of that specific conversation only).
ALTER TABLE public."conversations"
  ADD COLUMN IF NOT EXISTS "wallpaperUrl" text,
  ADD COLUMN IF NOT EXISTS "wallpaperUpdatedBy" text,
  ADD COLUMN IF NOT EXISTS "wallpaperUpdatedAt" double precision;
