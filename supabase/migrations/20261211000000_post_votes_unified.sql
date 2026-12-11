-- Reversible unified voting migration:
-- Preserves 100% of existing public."likes" rows as upvotes (voteValue = 1).
-- Does not delete or reset any historical engagement data.

ALTER TABLE public."likes"
  ADD COLUMN IF NOT EXISTS "voteValue" smallint NOT NULL DEFAULT 1
  CONSTRAINT likes_vote_value_check CHECK ("voteValue" IN (-1, 1));

-- Ensure one vote per user per target post (prevents duplicate votes)
CREATE UNIQUE INDEX IF NOT EXISTS likes_user_target_post_unique_idx
  ON public."likes" ("userId", "targetType", "targetId")
  WHERE "targetType" = 'post';
