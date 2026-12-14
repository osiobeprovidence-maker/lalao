-- Fix cycleStories audience CHECK constraint and location NOT NULL constraint
-- Previously ck_cycleStories_audience_enum only allowed ('community', 'nearby', 'friends'),
-- causing all new Cycles with 'everyone', 'close_friends', 'my_contacts', or 'selected_users' to fail insert!

ALTER TABLE public."cycleStories"
  DROP CONSTRAINT IF EXISTS "ck_cycleStories_audience_enum";

ALTER TABLE public."cycleStories"
  ADD CONSTRAINT "ck_cycleStories_audience_enum"
  CHECK ("audience" IS NULL OR "audience" IN (
    'community', 'nearby', 'friends',
    'everyone', 'close_friends', 'my_contacts', 'selected_users', 'public'
  ));

ALTER TABLE public."cycleStories"
  ALTER COLUMN "location" DROP NOT NULL,
  ALTER COLUMN "location" SET DEFAULT '';
