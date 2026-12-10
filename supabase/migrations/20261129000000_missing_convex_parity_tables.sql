BEGIN;

CREATE TABLE public."creatorPremiumGifts" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "gifterId" text NOT NULL,
  "recipientId" text NOT NULL,
  "subscriptionId" text NOT NULL,
  "durationDays" double precision NOT NULL,
  "createdAt" double precision NOT NULL
);
COMMENT ON TABLE public."creatorPremiumGifts" IS 'Convex source table: creatorPremiumGifts. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."creatorPremiumGifts" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."creatorPremiumGifts" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."creatorPremiumGifts" TO service_role;

CREATE TABLE public."maintenanceState" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "key" text NOT NULL,
  "value" text NOT NULL,
  "updatedAt" double precision NOT NULL
);
COMMENT ON TABLE public."maintenanceState" IS 'Convex source table: maintenanceState. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."maintenanceState" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."maintenanceState" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."maintenanceState" TO service_role;

ALTER TABLE public."creatorPremiumGifts"
  ADD CONSTRAINT "fk_creatorPremiumGifts_gifterId_users"
  FOREIGN KEY ("gifterId") REFERENCES public."users" ("_id")
  ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."creatorPremiumGifts"
  ADD CONSTRAINT "fk_creatorPremiumGifts_recipientId_users"
  FOREIGN KEY ("recipientId") REFERENCES public."users" ("_id")
  ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."creatorPremiumGifts"
  ADD CONSTRAINT "fk_creatorPremiumGifts_subscriptionId_creatorSubscriptions"
  FOREIGN KEY ("subscriptionId") REFERENCES public."creatorSubscriptions" ("_id")
  ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;

CREATE INDEX "idx_creatorPremiumGifts_by_gifter"
  ON public."creatorPremiumGifts" ("gifterId");
CREATE INDEX "idx_creatorPremiumGifts_by_recipient"
  ON public."creatorPremiumGifts" ("recipientId");
CREATE INDEX "idx_maintenanceState_by_key"
  ON public."maintenanceState" ("key");

COMMENT ON COLUMN public."creatorPremiumGifts"."durationDays" IS 'Convex validator: float64';
COMMENT ON COLUMN public."creatorPremiumGifts"."createdAt" IS 'Convex validator: float64';
COMMENT ON INDEX public."idx_creatorPremiumGifts_by_gifter" IS 'Convex non-unique index by_gifter on creatorPremiumGifts(gifterId)';
COMMENT ON INDEX public."idx_creatorPremiumGifts_by_recipient" IS 'Convex non-unique index by_recipient on creatorPremiumGifts(recipientId)';
COMMENT ON COLUMN public."maintenanceState"."key" IS 'Convex validator: string';
COMMENT ON COLUMN public."maintenanceState"."value" IS 'Convex validator: string';
COMMENT ON COLUMN public."maintenanceState"."updatedAt" IS 'Convex validator: float64';
COMMENT ON INDEX public."idx_maintenanceState_by_key" IS 'Convex non-unique index by_key on maintenanceState(key)';

COMMIT;
