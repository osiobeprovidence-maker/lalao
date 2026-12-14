-- Prevent duplicate unique view and like records per (storyId, userId, type)
-- Safe, idempotent migration preserving all existing interactions and allowing multiple replies.

DELETE FROM public."cycleStoryInteractions" a
USING public."cycleStoryInteractions" b
WHERE a."_id" > b."_id"
  AND a."storyId" = b."storyId"
  AND a."userId" = b."userId"
  AND a."type" = b."type"
  AND a."type" IN ('view', 'like');

CREATE UNIQUE INDEX IF NOT EXISTS "cycle_story_interactions_unique_view_like_idx"
  ON public."cycleStoryInteractions" ("storyId", "userId", "type")
  WHERE "type" IN ('view', 'like');
