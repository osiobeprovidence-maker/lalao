BEGIN;

ALTER TABLE public."users"
  ADD COLUMN IF NOT EXISTS "emailVerifiedAt" double precision;

COMMENT ON COLUMN public."users"."emailVerifiedAt" IS
  'Convex validator: optional(float64); set only after server-side email verification.';

COMMIT;
