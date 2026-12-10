-- Generated from convex/schema.ts by scripts/generate-supabase-schema.ts.
-- All source tables and fields are included; Convex IDs remain text for identity continuity.
-- This is a local-first parity schema. No live data is included.
BEGIN;

CREATE TABLE public."groupPresence" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "groupId" text NOT NULL,
  "userId" text NOT NULL,
  "connectionId" text NOT NULL,
  "lastActiveAt" double precision NOT NULL
);
COMMENT ON TABLE public."groupPresence" IS 'Convex source table: groupPresence. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."groupPresence" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."groupPresence" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."groupPresence" TO service_role;
CREATE TABLE public."virtualGifts" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "code" text NOT NULL,
  "name" text NOT NULL,
  "category" text NOT NULL,
  "imageUrl" text,
  "animation" text NOT NULL,
  "priceCredits" double precision NOT NULL,
  "isPremium" boolean NOT NULL,
  "isActive" boolean NOT NULL,
  "createdBy" text,
  "createdAt" double precision NOT NULL,
  "updatedAt" double precision NOT NULL
);
COMMENT ON TABLE public."virtualGifts" IS 'Convex source table: virtualGifts. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."virtualGifts" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."virtualGifts" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."virtualGifts" TO service_role;
CREATE TABLE public."giftTransactions" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "requestId" text NOT NULL,
  "senderId" text NOT NULL,
  "recipientId" text NOT NULL,
  "roomId" text NOT NULL,
  "giftId" text NOT NULL,
  "giftName" text NOT NULL,
  "giftPriceCredits" double precision NOT NULL,
  "recipientEarningsCredits" double precision NOT NULL,
  "platformCommissionCredits" double precision NOT NULL,
  "status" text NOT NULL CONSTRAINT "ck_giftTransactions_status_enum" CHECK ("status" IN ('completed', 'refunded', 'reversed', 'disputed')),
  "senderWalletTransactionId" text NOT NULL,
  "createdAt" double precision NOT NULL,
  "settledAt" double precision NOT NULL
);
COMMENT ON TABLE public."giftTransactions" IS 'Convex source table: giftTransactions. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."giftTransactions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."giftTransactions" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."giftTransactions" TO service_role;
CREATE TABLE public."giftEarnings" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "giftTransactionId" text NOT NULL,
  "recipientId" text NOT NULL,
  "amountCredits" double precision NOT NULL,
  "status" text NOT NULL CONSTRAINT "ck_giftEarnings_status_enum" CHECK ("status" IN ('pending', 'available', 'claimed', 'held', 'reversed')),
  "availableAt" double precision NOT NULL,
  "claimedAt" double precision,
  "walletTransactionId" text,
  "createdAt" double precision NOT NULL
);
COMMENT ON TABLE public."giftEarnings" IS 'Convex source table: giftEarnings. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."giftEarnings" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."giftEarnings" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."giftEarnings" TO service_role;
CREATE TABLE public."roomGiftEvents" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "giftTransactionId" text NOT NULL,
  "roomId" text NOT NULL,
  "senderId" text NOT NULL,
  "recipientId" text NOT NULL,
  "giftName" text NOT NULL,
  "imageUrl" text,
  "animation" text NOT NULL,
  "isPremium" boolean NOT NULL,
  "createdAt" double precision NOT NULL
);
COMMENT ON TABLE public."roomGiftEvents" IS 'Convex source table: roomGiftEvents. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."roomGiftEvents" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."roomGiftEvents" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."roomGiftEvents" TO service_role;
CREATE TABLE public."creatorFreeTrials" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "userId" text NOT NULL,
  "tier" text NOT NULL CONSTRAINT "ck_creatorFreeTrials_tier_enum" CHECK ("tier" IN ('creator')),
  "status" text NOT NULL CONSTRAINT "ck_creatorFreeTrials_status_enum" CHECK ("status" IN ('active', 'expired', 'converted')),
  "startedAt" double precision NOT NULL,
  "expiresAt" double precision NOT NULL,
  "previousVerificationTier" text CONSTRAINT "ck_creatorFreeTrials_previousVerificationTier_enum" CHECK ("previousVerificationTier" IN ('none', 'verified', 'priority', 'creator')),
  "previousVerificationStatus" text CONSTRAINT "ck_creatorFreeTrials_previousVerificationStatus_enum" CHECK ("previousVerificationStatus" IN ('inactive', 'active', 'expired', 'cancelled')),
  "previousVerificationExpiresAt" double precision,
  "previousCreatorPriorityWeight" double precision,
  "createdAt" double precision NOT NULL,
  "updatedAt" double precision NOT NULL,
  "expiredAt" double precision,
  "convertedAt" double precision
);
COMMENT ON TABLE public."creatorFreeTrials" IS 'Convex source table: creatorFreeTrials. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."creatorFreeTrials" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."creatorFreeTrials" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."creatorFreeTrials" TO service_role;
CREATE TABLE public."creatorTrialEmails" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "trialId" text NOT NULL,
  "userId" text NOT NULL,
  "kind" text NOT NULL CONSTRAINT "ck_creatorTrialEmails_kind_enum" CHECK ("kind" IN ('sevenDays', 'threeDays', 'oneDay', 'expired')),
  "status" text NOT NULL CONSTRAINT "ck_creatorTrialEmails_status_enum" CHECK ("status" IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  "scheduledAt" double precision NOT NULL,
  "attempts" double precision NOT NULL,
  "idempotencyKey" text NOT NULL,
  "resendId" text,
  "lastError" text,
  "sentAt" double precision,
  "sendingAt" double precision,
  "updatedAt" double precision NOT NULL
);
COMMENT ON TABLE public."creatorTrialEmails" IS 'Convex source table: creatorTrialEmails. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."creatorTrialEmails" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."creatorTrialEmails" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."creatorTrialEmails" TO service_role;
CREATE TABLE public."adPlacements" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "groupChatId" text NOT NULL,
  "conversationId" text NOT NULL,
  "campaignId" text NOT NULL,
  "anchorMessageId" text NOT NULL,
  "status" text NOT NULL CONSTRAINT "ck_adPlacements_status_enum" CHECK ("status" IN ('delivered', 'exhausted')),
  "servedAt" double precision,
  "createdAt" double precision NOT NULL
);
COMMENT ON TABLE public."adPlacements" IS 'Convex source table: adPlacements. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."adPlacements" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."adPlacements" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."adPlacements" TO service_role;
CREATE TABLE public."eggUserAccounts" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "userId" text NOT NULL,
  "availablePoints" double precision NOT NULL,
  "lifetimePoints" double precision NOT NULL,
  "todayPoints" double precision NOT NULL,
  "todayDate" text NOT NULL,
  "todayQualifyingSeconds" double precision NOT NULL,
  "todayMessagesCount" double precision NOT NULL,
  "todayRepliesCount" double precision NOT NULL,
  "todayConversationsCount" double precision NOT NULL,
  "todayReferralsCount" double precision NOT NULL,
  "todayNairaEarned" double precision NOT NULL,
  "totalNairaRedeemed" double precision NOT NULL,
  "status" text NOT NULL CONSTRAINT "ck_eggUserAccounts_status_enum" CHECK ("status" IN ('active', 'flagged', 'suspended')),
  "flagReason" text,
  "createdAt" double precision NOT NULL,
  "updatedAt" double precision NOT NULL
);
COMMENT ON TABLE public."eggUserAccounts" IS 'Convex source table: eggUserAccounts. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."eggUserAccounts" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."eggUserAccounts" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."eggUserAccounts" TO service_role;
CREATE TABLE public."eggActivitySessions" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "userId" text NOT NULL,
  "roomId" text NOT NULL,
  "sessionDate" text NOT NULL,
  "activeSeconds" double precision NOT NULL,
  "lastHeartbeatAt" double precision NOT NULL,
  "createdAt" double precision NOT NULL,
  "updatedAt" double precision NOT NULL
);
COMMENT ON TABLE public."eggActivitySessions" IS 'Convex source table: eggActivitySessions. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."eggActivitySessions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."eggActivitySessions" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."eggActivitySessions" TO service_role;
CREATE TABLE public."eggInteractions" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "userId" text NOT NULL,
  "targetUserId" text NOT NULL,
  "roomId" text NOT NULL,
  "date" text NOT NULL,
  "createdAt" double precision NOT NULL
);
COMMENT ON TABLE public."eggInteractions" IS 'Convex source table: eggInteractions. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."eggInteractions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."eggInteractions" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."eggInteractions" TO service_role;
CREATE TABLE public."eggTransactions" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "userId" text NOT NULL,
  "type" text NOT NULL CONSTRAINT "ck_eggTransactions_type_enum" CHECK ("type" IN ('earn_chat', 'earn_reply', 'earn_conversation', 'earn_social_connection', 'earn_referral', 'earn_time_threshold', 'redeem_airtime', 'redeem_data', 'admin_adjustment', 'refund')),
  "points" double precision NOT NULL,
  "pointsBefore" double precision NOT NULL,
  "pointsAfter" double precision NOT NULL,
  "nairaValue" double precision NOT NULL,
  "description" text NOT NULL,
  "roomId" text,
  "relatedMessageId" text,
  "relatedReferralId" text,
  "relatedRedemptionId" text,
  "metadata" jsonb,
  "createdAt" double precision NOT NULL
);
COMMENT ON TABLE public."eggTransactions" IS 'Convex source table: eggTransactions. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."eggTransactions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."eggTransactions" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."eggTransactions" TO service_role;
CREATE TABLE public."eggRedemptions" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "userId" text NOT NULL,
  "category" text NOT NULL CONSTRAINT "ck_eggRedemptions_category_enum" CHECK ("category" IN ('airtime', 'data')),
  "network" text NOT NULL,
  "phoneNumber" text NOT NULL,
  "packagePlan" text,
  "amountNaira" double precision NOT NULL,
  "pointsCost" double precision NOT NULL,
  "status" text NOT NULL CONSTRAINT "ck_eggRedemptions_status_enum" CHECK ("status" IN ('pending', 'processing', 'completed', 'failed', 'refunded', 'rejected')),
  "rejectionReason" text,
  "externalProviderRef" text,
  "idempotencyKey" text NOT NULL,
  "auditNote" text,
  "createdAt" double precision NOT NULL,
  "updatedAt" double precision NOT NULL
);
COMMENT ON TABLE public."eggRedemptions" IS 'Convex source table: eggRedemptions. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."eggRedemptions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."eggRedemptions" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."eggRedemptions" TO service_role;
CREATE TABLE public."eggDailyStats" (
  "_id" text PRIMARY KEY,
  "_creationTime" double precision NOT NULL DEFAULT (extract(epoch from clock_timestamp()) * 1000),
  "date" text NOT NULL,
  "totalActiveUsers" double precision NOT NULL,
  "totalPointsEarned" double precision NOT NULL,
  "totalNairaValue" double precision NOT NULL,
  "totalPointsRedeemed" double precision NOT NULL,
  "totalNairaRedeemed" double precision NOT NULL,
  "redemptionCount" double precision NOT NULL,
  "updatedAt" double precision NOT NULL
);
COMMENT ON TABLE public."eggDailyStats" IS 'Convex source table: eggDailyStats. RLS is enabled and no client policies are granted in this foundation.';
ALTER TABLE public."eggDailyStats" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."eggDailyStats" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."eggDailyStats" TO service_role;

-- Scalar v.id relationships are explicit, non-cascading and initially deferred.
ALTER TABLE public."groupPresence" ADD CONSTRAINT "fk_groupPresence_groupId_groupChats" FOREIGN KEY ("groupId") REFERENCES public."groupChats" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."groupPresence" ADD CONSTRAINT "fk_groupPresence_userId_users" FOREIGN KEY ("userId") REFERENCES public."users" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."virtualGifts" ADD CONSTRAINT "fk_virtualGifts_createdBy_users" FOREIGN KEY ("createdBy") REFERENCES public."users" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."giftTransactions" ADD CONSTRAINT "fk_giftTransactions_senderId_users" FOREIGN KEY ("senderId") REFERENCES public."users" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."giftTransactions" ADD CONSTRAINT "fk_giftTransactions_recipientId_users" FOREIGN KEY ("recipientId") REFERENCES public."users" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."giftTransactions" ADD CONSTRAINT "fk_giftTransactions_roomId_groupChats" FOREIGN KEY ("roomId") REFERENCES public."groupChats" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."giftTransactions" ADD CONSTRAINT "fk_giftTransactions_giftId_virtualGifts" FOREIGN KEY ("giftId") REFERENCES public."virtualGifts" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."giftTransactions" ADD CONSTRAINT "fk_giftTransactions_senderWalletTransactionId_wal_9785b22f" FOREIGN KEY ("senderWalletTransactionId") REFERENCES public."walletTransactions" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."giftEarnings" ADD CONSTRAINT "fk_giftEarnings_giftTransactionId_giftTransactions" FOREIGN KEY ("giftTransactionId") REFERENCES public."giftTransactions" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."giftEarnings" ADD CONSTRAINT "fk_giftEarnings_recipientId_users" FOREIGN KEY ("recipientId") REFERENCES public."users" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."giftEarnings" ADD CONSTRAINT "fk_giftEarnings_walletTransactionId_walletTransactions" FOREIGN KEY ("walletTransactionId") REFERENCES public."walletTransactions" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."roomGiftEvents" ADD CONSTRAINT "fk_roomGiftEvents_giftTransactionId_giftTransactions" FOREIGN KEY ("giftTransactionId") REFERENCES public."giftTransactions" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."roomGiftEvents" ADD CONSTRAINT "fk_roomGiftEvents_roomId_groupChats" FOREIGN KEY ("roomId") REFERENCES public."groupChats" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."roomGiftEvents" ADD CONSTRAINT "fk_roomGiftEvents_senderId_users" FOREIGN KEY ("senderId") REFERENCES public."users" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."roomGiftEvents" ADD CONSTRAINT "fk_roomGiftEvents_recipientId_users" FOREIGN KEY ("recipientId") REFERENCES public."users" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."creatorFreeTrials" ADD CONSTRAINT "fk_creatorFreeTrials_userId_users" FOREIGN KEY ("userId") REFERENCES public."users" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."creatorTrialEmails" ADD CONSTRAINT "fk_creatorTrialEmails_trialId_creatorFreeTrials" FOREIGN KEY ("trialId") REFERENCES public."creatorFreeTrials" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."creatorTrialEmails" ADD CONSTRAINT "fk_creatorTrialEmails_userId_users" FOREIGN KEY ("userId") REFERENCES public."users" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."adPlacements" ADD CONSTRAINT "fk_adPlacements_groupChatId_groupChats" FOREIGN KEY ("groupChatId") REFERENCES public."groupChats" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."adPlacements" ADD CONSTRAINT "fk_adPlacements_conversationId_conversations" FOREIGN KEY ("conversationId") REFERENCES public."conversations" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."adPlacements" ADD CONSTRAINT "fk_adPlacements_campaignId_adCampaigns" FOREIGN KEY ("campaignId") REFERENCES public."adCampaigns" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."adPlacements" ADD CONSTRAINT "fk_adPlacements_anchorMessageId_messages" FOREIGN KEY ("anchorMessageId") REFERENCES public."messages" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."eggUserAccounts" ADD CONSTRAINT "fk_eggUserAccounts_userId_users" FOREIGN KEY ("userId") REFERENCES public."users" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."eggActivitySessions" ADD CONSTRAINT "fk_eggActivitySessions_userId_users" FOREIGN KEY ("userId") REFERENCES public."users" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."eggActivitySessions" ADD CONSTRAINT "fk_eggActivitySessions_roomId_groupChats" FOREIGN KEY ("roomId") REFERENCES public."groupChats" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."eggInteractions" ADD CONSTRAINT "fk_eggInteractions_userId_users" FOREIGN KEY ("userId") REFERENCES public."users" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."eggInteractions" ADD CONSTRAINT "fk_eggInteractions_targetUserId_users" FOREIGN KEY ("targetUserId") REFERENCES public."users" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."eggInteractions" ADD CONSTRAINT "fk_eggInteractions_roomId_groupChats" FOREIGN KEY ("roomId") REFERENCES public."groupChats" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."eggTransactions" ADD CONSTRAINT "fk_eggTransactions_userId_users" FOREIGN KEY ("userId") REFERENCES public."users" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."eggTransactions" ADD CONSTRAINT "fk_eggTransactions_roomId_groupChats" FOREIGN KEY ("roomId") REFERENCES public."groupChats" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."eggTransactions" ADD CONSTRAINT "fk_eggTransactions_relatedMessageId_messages" FOREIGN KEY ("relatedMessageId") REFERENCES public."messages" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."eggTransactions" ADD CONSTRAINT "fk_eggTransactions_relatedReferralId_referralRelationships" FOREIGN KEY ("relatedReferralId") REFERENCES public."referralRelationships" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."eggTransactions" ADD CONSTRAINT "fk_eggTransactions_relatedRedemptionId_eggRedemptions" FOREIGN KEY ("relatedRedemptionId") REFERENCES public."eggRedemptions" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;
ALTER TABLE public."eggRedemptions" ADD CONSTRAINT "fk_eggRedemptions_userId_users" FOREIGN KEY ("userId") REFERENCES public."users" ("_id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED NOT VALID;

-- Convex indexes are non-unique unless guarded by a verified application invariant.
CREATE INDEX "idx_groupPresence_by_group" ON public."groupPresence" ("groupId");
CREATE INDEX "idx_groupPresence_by_group_connection" ON public."groupPresence" ("groupId", "connectionId");
CREATE INDEX "idx_virtualGifts_by_code" ON public."virtualGifts" ("code");
CREATE INDEX "idx_virtualGifts_by_active" ON public."virtualGifts" ("isActive");
CREATE INDEX "idx_giftTransactions_by_request" ON public."giftTransactions" ("requestId");
CREATE INDEX "idx_giftTransactions_by_sender" ON public."giftTransactions" ("senderId");
CREATE INDEX "idx_giftTransactions_by_recipient" ON public."giftTransactions" ("recipientId");
CREATE INDEX "idx_giftTransactions_by_room_created" ON public."giftTransactions" ("roomId", "createdAt");
CREATE INDEX "idx_giftEarnings_by_gift_transaction" ON public."giftEarnings" ("giftTransactionId");
CREATE INDEX "idx_giftEarnings_by_recipient_status" ON public."giftEarnings" ("recipientId", "status");
CREATE INDEX "idx_giftEarnings_by_status_available" ON public."giftEarnings" ("status", "availableAt");
CREATE INDEX "idx_roomGiftEvents_by_room_created" ON public."roomGiftEvents" ("roomId", "createdAt");
CREATE INDEX "idx_roomGiftEvents_by_transaction" ON public."roomGiftEvents" ("giftTransactionId");
CREATE INDEX "idx_creatorFreeTrials_by_user" ON public."creatorFreeTrials" ("userId");
CREATE INDEX "idx_creatorFreeTrials_by_status_expiry" ON public."creatorFreeTrials" ("status", "expiresAt");
CREATE INDEX "idx_creatorTrialEmails_by_trial_kind" ON public."creatorTrialEmails" ("trialId", "kind");
CREATE INDEX "idx_creatorTrialEmails_by_status_schedule" ON public."creatorTrialEmails" ("status", "scheduledAt");
CREATE INDEX "idx_adPlacements_by_group_created" ON public."adPlacements" ("groupChatId", "createdAt");
CREATE INDEX "idx_adPlacements_by_conversation" ON public."adPlacements" ("conversationId");
CREATE INDEX "idx_adPlacements_by_anchor" ON public."adPlacements" ("anchorMessageId");
CREATE INDEX "idx_adPlacements_by_campaign" ON public."adPlacements" ("campaignId");
CREATE INDEX "idx_eggUserAccounts_by_user" ON public."eggUserAccounts" ("userId");
CREATE INDEX "idx_eggUserAccounts_by_status" ON public."eggUserAccounts" ("status");
CREATE INDEX "idx_eggActivitySessions_by_user_date" ON public."eggActivitySessions" ("userId", "sessionDate");
CREATE INDEX "idx_eggActivitySessions_by_user_room_date" ON public."eggActivitySessions" ("userId", "roomId", "sessionDate");
CREATE INDEX "idx_eggInteractions_by_user_date" ON public."eggInteractions" ("userId", "date");
CREATE INDEX "idx_eggInteractions_by_user_target_date" ON public."eggInteractions" ("userId", "targetUserId", "date");
CREATE INDEX "idx_eggTransactions_by_user" ON public."eggTransactions" ("userId");
CREATE INDEX "idx_eggTransactions_by_user_created" ON public."eggTransactions" ("userId", "createdAt");
CREATE INDEX "idx_eggTransactions_by_type" ON public."eggTransactions" ("type");
CREATE INDEX "idx_eggRedemptions_by_user" ON public."eggRedemptions" ("userId");
CREATE INDEX "idx_eggRedemptions_by_status" ON public."eggRedemptions" ("status");
CREATE INDEX "idx_eggRedemptions_by_idempotency" ON public."eggRedemptions" ("idempotencyKey");
CREATE INDEX "idx_eggDailyStats_by_date" ON public."eggDailyStats" ("date");

COMMENT ON COLUMN public."groupPresence"."connectionId" IS 'Convex validator: string';
COMMENT ON COLUMN public."groupPresence"."lastActiveAt" IS 'Convex validator: float64';
COMMENT ON INDEX public."idx_groupPresence_by_group" IS 'Convex non-unique index by_group on groupPresence(groupId)';
COMMENT ON INDEX public."idx_groupPresence_by_group_connection" IS 'Convex non-unique index by_group_connection on groupPresence(groupId,connectionId)';
COMMENT ON COLUMN public."virtualGifts"."code" IS 'Convex validator: string';
COMMENT ON COLUMN public."virtualGifts"."name" IS 'Convex validator: string';
COMMENT ON COLUMN public."virtualGifts"."category" IS 'Convex validator: string';
COMMENT ON COLUMN public."virtualGifts"."imageUrl" IS 'Convex validator: optional(string)';
COMMENT ON COLUMN public."virtualGifts"."animation" IS 'Convex validator: string';
COMMENT ON COLUMN public."virtualGifts"."priceCredits" IS 'Convex validator: float64';
COMMENT ON COLUMN public."virtualGifts"."isPremium" IS 'Convex validator: boolean';
COMMENT ON COLUMN public."virtualGifts"."isActive" IS 'Convex validator: boolean';
COMMENT ON COLUMN public."virtualGifts"."createdAt" IS 'Convex validator: float64';
COMMENT ON COLUMN public."virtualGifts"."updatedAt" IS 'Convex validator: float64';
COMMENT ON INDEX public."idx_virtualGifts_by_code" IS 'Convex non-unique index by_code on virtualGifts(code)';
COMMENT ON INDEX public."idx_virtualGifts_by_active" IS 'Convex non-unique index by_active on virtualGifts(isActive)';
COMMENT ON COLUMN public."giftTransactions"."requestId" IS 'Convex validator: string';
COMMENT ON COLUMN public."giftTransactions"."giftName" IS 'Convex validator: string';
COMMENT ON COLUMN public."giftTransactions"."giftPriceCredits" IS 'Convex validator: float64';
COMMENT ON COLUMN public."giftTransactions"."recipientEarningsCredits" IS 'Convex validator: float64';
COMMENT ON COLUMN public."giftTransactions"."platformCommissionCredits" IS 'Convex validator: float64';
COMMENT ON COLUMN public."giftTransactions"."status" IS 'Convex validator: union(literal("completed"),literal("refunded"),literal("reversed"),literal("disputed"))';
COMMENT ON COLUMN public."giftTransactions"."createdAt" IS 'Convex validator: float64';
COMMENT ON COLUMN public."giftTransactions"."settledAt" IS 'Convex validator: float64';
COMMENT ON INDEX public."idx_giftTransactions_by_request" IS 'Convex non-unique index by_request on giftTransactions(requestId)';
COMMENT ON INDEX public."idx_giftTransactions_by_sender" IS 'Convex non-unique index by_sender on giftTransactions(senderId)';
COMMENT ON INDEX public."idx_giftTransactions_by_recipient" IS 'Convex non-unique index by_recipient on giftTransactions(recipientId)';
COMMENT ON INDEX public."idx_giftTransactions_by_room_created" IS 'Convex non-unique index by_room_created on giftTransactions(roomId,createdAt)';
COMMENT ON COLUMN public."giftEarnings"."amountCredits" IS 'Convex validator: float64';
COMMENT ON COLUMN public."giftEarnings"."status" IS 'Convex validator: union(literal("pending"),literal("available"),literal("claimed"),literal("held"),literal("reversed"))';
COMMENT ON COLUMN public."giftEarnings"."availableAt" IS 'Convex validator: float64';
COMMENT ON COLUMN public."giftEarnings"."claimedAt" IS 'Convex validator: optional(float64)';
COMMENT ON COLUMN public."giftEarnings"."createdAt" IS 'Convex validator: float64';
COMMENT ON INDEX public."idx_giftEarnings_by_gift_transaction" IS 'Convex non-unique index by_gift_transaction on giftEarnings(giftTransactionId)';
COMMENT ON INDEX public."idx_giftEarnings_by_recipient_status" IS 'Convex non-unique index by_recipient_status on giftEarnings(recipientId,status)';
COMMENT ON INDEX public."idx_giftEarnings_by_status_available" IS 'Convex non-unique index by_status_available on giftEarnings(status,availableAt)';
COMMENT ON COLUMN public."roomGiftEvents"."giftName" IS 'Convex validator: string';
COMMENT ON COLUMN public."roomGiftEvents"."imageUrl" IS 'Convex validator: optional(string)';
COMMENT ON COLUMN public."roomGiftEvents"."animation" IS 'Convex validator: string';
COMMENT ON COLUMN public."roomGiftEvents"."isPremium" IS 'Convex validator: boolean';
COMMENT ON COLUMN public."roomGiftEvents"."createdAt" IS 'Convex validator: float64';
COMMENT ON INDEX public."idx_roomGiftEvents_by_room_created" IS 'Convex non-unique index by_room_created on roomGiftEvents(roomId,createdAt)';
COMMENT ON INDEX public."idx_roomGiftEvents_by_transaction" IS 'Convex non-unique index by_transaction on roomGiftEvents(giftTransactionId)';
COMMENT ON COLUMN public."creatorFreeTrials"."tier" IS 'Convex validator: literal("creator")';
COMMENT ON COLUMN public."creatorFreeTrials"."status" IS 'Convex validator: union(literal("active"),literal("expired"),literal("converted"))';
COMMENT ON COLUMN public."creatorFreeTrials"."startedAt" IS 'Convex validator: float64';
COMMENT ON COLUMN public."creatorFreeTrials"."expiresAt" IS 'Convex validator: float64';
COMMENT ON COLUMN public."creatorFreeTrials"."previousVerificationTier" IS 'Convex validator: optional(union(literal("none"),literal("verified"),literal("priority"),literal("creator")))';
COMMENT ON COLUMN public."creatorFreeTrials"."previousVerificationStatus" IS 'Convex validator: optional(union(literal("inactive"),literal("active"),literal("expired"),literal("cancelled")))';
COMMENT ON COLUMN public."creatorFreeTrials"."previousVerificationExpiresAt" IS 'Convex validator: optional(float64)';
COMMENT ON COLUMN public."creatorFreeTrials"."previousCreatorPriorityWeight" IS 'Convex validator: optional(float64)';
COMMENT ON COLUMN public."creatorFreeTrials"."createdAt" IS 'Convex validator: float64';
COMMENT ON COLUMN public."creatorFreeTrials"."updatedAt" IS 'Convex validator: float64';
COMMENT ON COLUMN public."creatorFreeTrials"."expiredAt" IS 'Convex validator: optional(float64)';
COMMENT ON COLUMN public."creatorFreeTrials"."convertedAt" IS 'Convex validator: optional(float64)';
COMMENT ON INDEX public."idx_creatorFreeTrials_by_user" IS 'Convex non-unique index by_user on creatorFreeTrials(userId)';
COMMENT ON INDEX public."idx_creatorFreeTrials_by_status_expiry" IS 'Convex non-unique index by_status_expiry on creatorFreeTrials(status,expiresAt)';
COMMENT ON COLUMN public."creatorTrialEmails"."kind" IS 'Convex validator: union(literal("sevenDays"),literal("threeDays"),literal("oneDay"),literal("expired"))';
COMMENT ON COLUMN public."creatorTrialEmails"."status" IS 'Convex validator: union(literal("pending"),literal("sending"),literal("sent"),literal("failed"),literal("skipped"))';
COMMENT ON COLUMN public."creatorTrialEmails"."scheduledAt" IS 'Convex validator: float64';
COMMENT ON COLUMN public."creatorTrialEmails"."attempts" IS 'Convex validator: float64';
COMMENT ON COLUMN public."creatorTrialEmails"."idempotencyKey" IS 'Convex validator: string';
COMMENT ON COLUMN public."creatorTrialEmails"."resendId" IS 'Convex validator: optional(string)';
COMMENT ON COLUMN public."creatorTrialEmails"."lastError" IS 'Convex validator: optional(string)';
COMMENT ON COLUMN public."creatorTrialEmails"."sentAt" IS 'Convex validator: optional(float64)';
COMMENT ON COLUMN public."creatorTrialEmails"."sendingAt" IS 'Convex validator: optional(float64)';
COMMENT ON COLUMN public."creatorTrialEmails"."updatedAt" IS 'Convex validator: float64';
COMMENT ON INDEX public."idx_creatorTrialEmails_by_trial_kind" IS 'Convex non-unique index by_trial_kind on creatorTrialEmails(trialId,kind)';
COMMENT ON INDEX public."idx_creatorTrialEmails_by_status_schedule" IS 'Convex non-unique index by_status_schedule on creatorTrialEmails(status,scheduledAt)';
COMMENT ON COLUMN public."adPlacements"."status" IS 'Convex validator: union(literal("delivered"),literal("exhausted"))';
COMMENT ON COLUMN public."adPlacements"."servedAt" IS 'Convex validator: optional(float64)';
COMMENT ON COLUMN public."adPlacements"."createdAt" IS 'Convex validator: float64';
COMMENT ON INDEX public."idx_adPlacements_by_group_created" IS 'Convex non-unique index by_group_created on adPlacements(groupChatId,createdAt)';
COMMENT ON INDEX public."idx_adPlacements_by_conversation" IS 'Convex non-unique index by_conversation on adPlacements(conversationId)';
COMMENT ON INDEX public."idx_adPlacements_by_anchor" IS 'Convex non-unique index by_anchor on adPlacements(anchorMessageId)';
COMMENT ON INDEX public."idx_adPlacements_by_campaign" IS 'Convex non-unique index by_campaign on adPlacements(campaignId)';
COMMENT ON COLUMN public."eggUserAccounts"."availablePoints" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggUserAccounts"."lifetimePoints" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggUserAccounts"."todayPoints" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggUserAccounts"."todayDate" IS 'Convex validator: string';
COMMENT ON COLUMN public."eggUserAccounts"."todayQualifyingSeconds" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggUserAccounts"."todayMessagesCount" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggUserAccounts"."todayRepliesCount" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggUserAccounts"."todayConversationsCount" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggUserAccounts"."todayReferralsCount" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggUserAccounts"."todayNairaEarned" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggUserAccounts"."totalNairaRedeemed" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggUserAccounts"."status" IS 'Convex validator: union(literal("active"),literal("flagged"),literal("suspended"))';
COMMENT ON COLUMN public."eggUserAccounts"."flagReason" IS 'Convex validator: optional(string)';
COMMENT ON COLUMN public."eggUserAccounts"."createdAt" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggUserAccounts"."updatedAt" IS 'Convex validator: float64';
COMMENT ON INDEX public."idx_eggUserAccounts_by_user" IS 'Convex non-unique index by_user on eggUserAccounts(userId)';
COMMENT ON INDEX public."idx_eggUserAccounts_by_status" IS 'Convex non-unique index by_status on eggUserAccounts(status)';
COMMENT ON COLUMN public."eggActivitySessions"."sessionDate" IS 'Convex validator: string';
COMMENT ON COLUMN public."eggActivitySessions"."activeSeconds" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggActivitySessions"."lastHeartbeatAt" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggActivitySessions"."createdAt" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggActivitySessions"."updatedAt" IS 'Convex validator: float64';
COMMENT ON INDEX public."idx_eggActivitySessions_by_user_date" IS 'Convex non-unique index by_user_date on eggActivitySessions(userId,sessionDate)';
COMMENT ON INDEX public."idx_eggActivitySessions_by_user_room_date" IS 'Convex non-unique index by_user_room_date on eggActivitySessions(userId,roomId,sessionDate)';
COMMENT ON COLUMN public."eggInteractions"."date" IS 'Convex validator: string';
COMMENT ON COLUMN public."eggInteractions"."createdAt" IS 'Convex validator: float64';
COMMENT ON INDEX public."idx_eggInteractions_by_user_date" IS 'Convex non-unique index by_user_date on eggInteractions(userId,date)';
COMMENT ON INDEX public."idx_eggInteractions_by_user_target_date" IS 'Convex non-unique index by_user_target_date on eggInteractions(userId,targetUserId,date)';
COMMENT ON COLUMN public."eggTransactions"."type" IS 'Convex validator: union(literal("earn_chat"),literal("earn_reply"),literal("earn_conversation"),literal("earn_social_connection"),literal("earn_referral"),literal("earn_time_threshold"),literal("redeem_airtime"),literal("redeem_data"),literal("admin_adjustment"),literal("refund"))';
COMMENT ON COLUMN public."eggTransactions"."points" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggTransactions"."pointsBefore" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggTransactions"."pointsAfter" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggTransactions"."nairaValue" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggTransactions"."description" IS 'Convex validator: string';
COMMENT ON COLUMN public."eggTransactions"."metadata" IS 'Convex validator: optional(any)';
COMMENT ON COLUMN public."eggTransactions"."createdAt" IS 'Convex validator: float64';
COMMENT ON INDEX public."idx_eggTransactions_by_user" IS 'Convex non-unique index by_user on eggTransactions(userId)';
COMMENT ON INDEX public."idx_eggTransactions_by_user_created" IS 'Convex non-unique index by_user_created on eggTransactions(userId,createdAt)';
COMMENT ON INDEX public."idx_eggTransactions_by_type" IS 'Convex non-unique index by_type on eggTransactions(type)';
COMMENT ON COLUMN public."eggRedemptions"."category" IS 'Convex validator: union(literal("airtime"),literal("data"))';
COMMENT ON COLUMN public."eggRedemptions"."network" IS 'Convex validator: string';
COMMENT ON COLUMN public."eggRedemptions"."phoneNumber" IS 'Convex validator: string';
COMMENT ON COLUMN public."eggRedemptions"."packagePlan" IS 'Convex validator: optional(string)';
COMMENT ON COLUMN public."eggRedemptions"."amountNaira" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggRedemptions"."pointsCost" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggRedemptions"."status" IS 'Convex validator: union(literal("pending"),literal("processing"),literal("completed"),literal("failed"),literal("refunded"),literal("rejected"))';
COMMENT ON COLUMN public."eggRedemptions"."rejectionReason" IS 'Convex validator: optional(string)';
COMMENT ON COLUMN public."eggRedemptions"."externalProviderRef" IS 'Convex validator: optional(string)';
COMMENT ON COLUMN public."eggRedemptions"."idempotencyKey" IS 'Convex validator: string';
COMMENT ON COLUMN public."eggRedemptions"."auditNote" IS 'Convex validator: optional(string)';
COMMENT ON COLUMN public."eggRedemptions"."createdAt" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggRedemptions"."updatedAt" IS 'Convex validator: float64';
COMMENT ON INDEX public."idx_eggRedemptions_by_user" IS 'Convex non-unique index by_user on eggRedemptions(userId)';
COMMENT ON INDEX public."idx_eggRedemptions_by_status" IS 'Convex non-unique index by_status on eggRedemptions(status)';
COMMENT ON INDEX public."idx_eggRedemptions_by_idempotency" IS 'Convex non-unique index by_idempotency on eggRedemptions(idempotencyKey)';
COMMENT ON COLUMN public."eggDailyStats"."date" IS 'Convex validator: string';
COMMENT ON COLUMN public."eggDailyStats"."totalActiveUsers" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggDailyStats"."totalPointsEarned" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggDailyStats"."totalNairaValue" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggDailyStats"."totalPointsRedeemed" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggDailyStats"."totalNairaRedeemed" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggDailyStats"."redemptionCount" IS 'Convex validator: float64';
COMMENT ON COLUMN public."eggDailyStats"."updatedAt" IS 'Convex validator: float64';
COMMENT ON INDEX public."idx_eggDailyStats_by_date" IS 'Convex non-unique index by_date on eggDailyStats(date)';

-- Enforce known atomic uniqueness/idempotency invariants in the new store.


-- Additive columns and indexes for tables that already exist in the migration chain.
CREATE INDEX IF NOT EXISTS "idx_posts_by_author_created_at" ON public."posts" ("authorId", "createdAt");
CREATE INDEX IF NOT EXISTS "idx_comments_by_author_created_at" ON public."comments" ("authorId", "createdAt");
ALTER TABLE public."groupChats" ADD COLUMN IF NOT EXISTS "chatroomStatus" text CONSTRAINT "ck_groupChats_chatroomStatus_enum" CHECK ("chatroomStatus" IN ('active', 'inactive'));
ALTER TABLE public."groupChats" ADD COLUMN IF NOT EXISTS "welcomeMessage" text;
ALTER TABLE public."groupChats" ADD COLUMN IF NOT EXISTS "requiresJoinApproval" boolean;
ALTER TABLE public."messages" ADD COLUMN IF NOT EXISTS "expiresAt" double precision;
CREATE INDEX IF NOT EXISTS "idx_messages_by_conversation_created_at" ON public."messages" ("conversationId", "createdAt");
ALTER TABLE public."subscriptionReservations" ADD COLUMN IF NOT EXISTS "bachsReference" text;
ALTER TABLE public."subscriptionReservations" ADD COLUMN IF NOT EXISTS "bachsCheckoutId" text;
CREATE INDEX IF NOT EXISTS "idx_subscriptionReservations_by_bachs_reference" ON public."subscriptionReservations" ("bachsReference");
CREATE INDEX IF NOT EXISTS "idx_rallyParticipants_by_user_created_at" ON public."rallyParticipants" ("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "idx_rallies_by_creator_created_at" ON public."rallies" ("creatorId", "createdAt");
ALTER TABLE public."adCampaigns" ADD COLUMN IF NOT EXISTS "durationMs" double precision;
ALTER TABLE public."adCampaigns" ADD COLUMN IF NOT EXISTS "placement" text CONSTRAINT "ck_adCampaigns_placement_enum" CHECK ("placement" IN ('feed', 'room'));
ALTER TABLE public."adCampaigns" ADD COLUMN IF NOT EXISTS "roomId" text;
ALTER TABLE public."adCampaigns" ADD COLUMN IF NOT EXISTS "maxImpressionsPerDay" double precision;
CREATE INDEX IF NOT EXISTS "idx_adCampaigns_by_room_status" ON public."adCampaigns" ("roomId", "status");
ALTER TABLE public."adEvents" ADD COLUMN IF NOT EXISTS "timeBucket" text;
CREATE INDEX IF NOT EXISTS "idx_adEvents_by_viewer_timestamp" ON public."adEvents" ("viewerUserId", "timestamp");
CREATE INDEX IF NOT EXISTS "idx_adEvents_by_campaign_user_dedup" ON public."adEvents" ("campaignId", "eventType", "viewerUserId", "dateBucket");

COMMIT;
