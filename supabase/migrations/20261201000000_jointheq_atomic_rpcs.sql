-- Batch 6 / 6.1: Atomic JointheQ, Reward & Egg RPCs
-- Non-destructive additive migration; uses FOR UPDATE row locking, fixed search_path, and service_role-only grants.

CREATE OR REPLACE FUNCTION public.lalao_jointheq_reserve_slot(
  p_user_id text,
  p_subscription_id text,
  p_now bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_listing record;
  v_existing record;
  v_res_id text;
  v_expires_at bigint;
BEGIN
  SELECT * INTO v_listing
  FROM public."subscriptionListings"
  WHERE "_id" = p_subscription_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'LISTING_NOT_FOUND';
  END IF;

  IF COALESCE(v_listing."status", '') <> 'active' THEN
    RAISE EXCEPTION 'LISTING_INACTIVE';
  END IF;

  SELECT * INTO v_existing
  FROM public."subscriptionReservations"
  WHERE "subscriptionId" = p_subscription_id
    AND "userId" = p_user_id
    AND "status" = 'pending'
    AND "expiresAt" > p_now
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object('reservationId', v_existing."_id", 'expiresAt', v_existing."expiresAt", 'duplicate', true);
  END IF;

  IF COALESCE(v_listing."availableSlots", 0) <= 0 THEN
    RAISE EXCEPTION 'NO_SLOTS_AVAILABLE';
  END IF;

  v_res_id := 'res_' || replace(gen_random_uuid()::text, '-', '');
  v_expires_at := p_now + (15 * 60 * 1000);

  UPDATE public."subscriptionListings"
  SET "availableSlots" = "availableSlots" - 1,
      "updatedAt" = p_now
  WHERE "_id" = p_subscription_id;

  INSERT INTO public."subscriptionReservations" ("_id", "subscriptionId", "userId", "status", "expiresAt", "createdAt")
  VALUES (v_res_id, p_subscription_id, p_user_id, 'pending', v_expires_at, p_now);

  RETURN jsonb_build_object('reservationId', v_res_id, 'expiresAt', v_expires_at, 'duplicate', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.lalao_jointheq_join_via_wallet(
  p_user_id text,
  p_subscription_id text,
  p_idempotency_key text,
  p_now bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_listing record;
  v_wallet record;
  v_existing_tx record;
  v_reservation record;
  v_price numeric;
  v_tx_id text;
  v_mem_id text;
BEGIN
  -- Idempotency check
  SELECT * INTO v_existing_tx
  FROM public."walletTransactions"
  WHERE "reference" = p_idempotency_key AND "userId" = p_user_id
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object('success', true, 'idempotent', true, 'reference', p_idempotency_key);
  END IF;

  SELECT * INTO v_listing
  FROM public."subscriptionListings"
  WHERE "_id" = p_subscription_id
  FOR UPDATE;

  IF NOT FOUND OR COALESCE(v_listing."status", '') <> 'active' THEN
    RAISE EXCEPTION 'LISTING_UNAVAILABLE';
  END IF;

  -- Consume a valid pending reservation for this user if one exists; otherwise require & decrement availableSlots
  SELECT * INTO v_reservation
  FROM public."subscriptionReservations"
  WHERE "subscriptionId" = p_subscription_id
    AND "userId" = p_user_id
    AND "status" = 'pending'
    AND "expiresAt" > p_now
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public."subscriptionReservations"
    SET "status" = 'consumed', "updatedAt" = p_now
    WHERE "_id" = v_reservation."_id";
  ELSE
    IF COALESCE(v_listing."availableSlots", 0) <= 0 THEN
      RAISE EXCEPTION 'NO_SLOTS_AVAILABLE';
    END IF;
    UPDATE public."subscriptionListings"
    SET "availableSlots" = "availableSlots" - 1,
        "updatedAt" = p_now
    WHERE "_id" = p_subscription_id;
  END IF;

  v_price := COALESCE(v_listing."pricePerSlot", 0);

  SELECT * INTO v_wallet
  FROM public."userWallets"
  WHERE "userId" = p_user_id
  FOR UPDATE;

  IF NOT FOUND OR COALESCE(v_wallet."balance", 0) < v_price THEN
    RAISE EXCEPTION 'INSUFFICIENT_BALANCE';
  END IF;

  v_tx_id := 'tx_' || replace(gen_random_uuid()::text, '-', '');
  v_mem_id := 'mem_' || replace(gen_random_uuid()::text, '-', '');

  UPDATE public."userWallets"
  SET "balance" = "balance" - v_price,
      "updatedAt" = p_now
  WHERE "_id" = v_wallet."_id";

  INSERT INTO public."walletTransactions" ("_id", "walletId", "userId", "type", "amount", "status", "reference", "createdAt")
  VALUES (v_tx_id, v_wallet."_id", p_user_id, 'debit', v_price, 'completed', p_idempotency_key, p_now);

  INSERT INTO public."subscriptionMemberships" ("_id", "subscriptionId", "pageId", "userId", "status", "createdAt", "updatedAt")
  VALUES (v_mem_id, p_subscription_id, v_listing."pageId", p_user_id, 'active', p_now, p_now);

  RETURN jsonb_build_object('success', true, 'membershipId', v_mem_id, 'transactionId', v_tx_id, 'amountDebited', v_price);
END;
$$;

CREATE OR REPLACE FUNCTION public.lalao_claim_reward(
  p_user_id text,
  p_reward_id text,
  p_now bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reward record;
  v_user record;
  v_cost numeric;
  v_red_id text;
BEGIN
  SELECT * INTO v_reward
  FROM public."rewardItems"
  WHERE "_id" = p_reward_id AND "status" = 'active'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'REWARD_NOT_FOUND';
  END IF;

  v_cost := COALESCE(v_reward."pointsCost", 0);

  SELECT * INTO v_user
  FROM public."users"
  WHERE "_id" = p_user_id
  FOR UPDATE;

  IF NOT FOUND OR COALESCE(v_user."rewardPoints", 0) < v_cost THEN
    RAISE EXCEPTION 'INSUFFICIENT_BALANCE';
  END IF;

  UPDATE public."users"
  SET "rewardPoints" = COALESCE("rewardPoints", 0) - v_cost,
      "updatedAt" = p_now
  WHERE "_id" = p_user_id;

  v_red_id := 'rred_' || replace(gen_random_uuid()::text, '-', '');
  INSERT INTO public."rewardRedemptions" ("_id", "userId", "rewardId", "status", "createdAt", "updatedAt")
  VALUES (v_red_id, p_user_id, p_reward_id, 'pending', p_now, p_now);

  RETURN jsonb_build_object('success', true, 'redemptionId', v_red_id, 'costDebited', v_cost);
END;
$$;

CREATE OR REPLACE FUNCTION public.lalao_redeem_egg_reward(
  p_user_id text,
  p_reward_id text,
  p_now bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reward record;
  v_acc record;
  v_cost numeric;
  v_red_id text;
BEGIN
  SELECT * INTO v_reward
  FROM public."rewardItems"
  WHERE "_id" = p_reward_id AND "status" = 'active'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'REWARD_NOT_FOUND';
  END IF;

  v_cost := COALESCE(v_reward."pointsCost", 0);

  SELECT * INTO v_acc
  FROM public."eggUserAccounts"
  WHERE "userId" = p_user_id
  FOR UPDATE;

  IF NOT FOUND OR COALESCE(v_acc."balance", 0) < v_cost THEN
    RAISE EXCEPTION 'INSUFFICIENT_BALANCE';
  END IF;

  UPDATE public."eggUserAccounts"
  SET "balance" = COALESCE("balance", 0) - v_cost,
      "updatedAt" = p_now
  WHERE "_id" = v_acc."_id";

  v_red_id := 'eggr_' || replace(gen_random_uuid()::text, '-', '');
  INSERT INTO public."eggRedemptions" ("_id", "userId", "rewardId", "cost", "status", "createdAt")
  VALUES (v_red_id, p_user_id, p_reward_id, v_cost, 'pending', p_now);

  RETURN jsonb_build_object('success', true, 'redemptionId', v_red_id, 'costDebited', v_cost);
END;
$$;

REVOKE ALL ON FUNCTION public.lalao_jointheq_reserve_slot(text, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lalao_jointheq_reserve_slot(text, text, bigint) TO service_role;

REVOKE ALL ON FUNCTION public.lalao_jointheq_join_via_wallet(text, text, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lalao_jointheq_join_via_wallet(text, text, text, bigint) TO service_role;

REVOKE ALL ON FUNCTION public.lalao_claim_reward(text, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lalao_claim_reward(text, text, bigint) TO service_role;

REVOKE ALL ON FUNCTION public.lalao_redeem_egg_reward(text, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lalao_redeem_egg_reward(text, text, bigint) TO service_role;
