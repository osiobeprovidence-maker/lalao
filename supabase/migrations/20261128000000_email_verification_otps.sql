BEGIN;

CREATE TABLE IF NOT EXISTS public."emailVerificationOtps" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "userId" text NOT NULL,
  "email" text NOT NULL,
  "codeHash" text NOT NULL,
  "attempts" double precision NOT NULL,
  "createdAt" double precision NOT NULL,
  "expiresAt" double precision NOT NULL,
  "consumedAt" double precision
);

COMMENT ON TABLE public."emailVerificationOtps" IS
  'Convex source table: emailVerificationOtps. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."emailVerificationOtps" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."emailVerificationOtps" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."emailVerificationOtps" TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_emailVerificationOtps_userId_users'
      AND conrelid = 'public."emailVerificationOtps"'::regclass
  ) THEN
    ALTER TABLE public."emailVerificationOtps"
      ADD CONSTRAINT "fk_emailVerificationOtps_userId_users"
      FOREIGN KEY ("userId") REFERENCES public."users" ("_id")
      ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_emailVerificationOtps_by_user"
  ON public."emailVerificationOtps" ("userId");
CREATE INDEX IF NOT EXISTS "idx_emailVerificationOtps_by_user_created"
  ON public."emailVerificationOtps" ("userId", "createdAt");

COMMENT ON COLUMN public."emailVerificationOtps"."email" IS 'Convex validator: string';
COMMENT ON COLUMN public."emailVerificationOtps"."codeHash" IS 'Convex validator: string';
COMMENT ON COLUMN public."emailVerificationOtps"."attempts" IS 'Convex validator: float64';
COMMENT ON COLUMN public."emailVerificationOtps"."createdAt" IS 'Convex validator: float64';
COMMENT ON COLUMN public."emailVerificationOtps"."expiresAt" IS 'Convex validator: float64';
COMMENT ON COLUMN public."emailVerificationOtps"."consumedAt" IS 'Convex validator: optional(float64)';
COMMENT ON INDEX public."idx_emailVerificationOtps_by_user" IS 'Convex non-unique index by_user on emailVerificationOtps(userId)';
COMMENT ON INDEX public."idx_emailVerificationOtps_by_user_created" IS 'Convex non-unique index by_user_created on emailVerificationOtps(userId,createdAt)';

COMMIT;
