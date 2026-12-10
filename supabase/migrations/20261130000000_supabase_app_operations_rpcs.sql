-- Additive server-only RPCs for Supabase-first Creator Tier BACHS settlement.
-- Preserves Convex parity schema (no new tables or columns) and enforces service_role-only execution.

CREATE OR REPLACE FUNCTION public.settle_lalao_creator_subscription(
  p_reference text,
  p_amount integer,
  p_checkout_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_purchase record;
  v_user record;
  v_now bigint := (extract(epoch FROM clock_timestamp()) * 1000)::bigint;
  v_duration_ms bigint := 30::bigint * 24 * 60 * 60 * 1000;
  v_expires_at bigint;
  v_priority_weight double precision := 1.0;
  v_tier_name text := 'Standard Verified';
BEGIN
  IF p_reference IS NULL OR btrim(p_reference) = '' OR p_checkout_id IS NULL OR btrim(p_checkout_id) = '' THEN
    RAISE EXCEPTION 'Invalid creator subscription settlement parameters' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_purchase
  FROM public."creatorSubscriptions"
  WHERE "bachsReference" = p_reference
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Creator subscription payment not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_purchase."status" = 'active' THEN
    RETURN jsonb_build_object(
      'success', true,
      'alreadySettled', true,
      'subscriptionId', v_purchase."_id",
      'tier', v_purchase."tier",
      'expiresAt', v_purchase."expiresAt"
    );
  END IF;

  IF v_purchase."status" <> 'pending'
     OR v_purchase."price" <> p_amount
     OR coalesce(v_purchase."currency", 'NGN') <> 'NGN'
     OR (v_purchase."bachsCheckoutId" IS NOT NULL AND v_purchase."bachsCheckoutId" <> '' AND v_purchase."bachsCheckoutId" <> p_checkout_id) THEN
    RAISE EXCEPTION 'Verified Batch payment does not match the pending creator subscription' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_user
  FROM public."users"
  WHERE "_id" = v_purchase."userId"
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Creator account not found' USING ERRCODE = 'P0002';
  END IF;

  v_expires_at := v_now + v_duration_ms;

  UPDATE public."creatorSubscriptions"
  SET "status" = 'cancelled',
      "cancelledAt" = v_now,
      "updatedAt" = v_now
  WHERE "userId" = v_purchase."userId"
    AND "status" = 'active'
    AND "_id" <> v_purchase."_id";

  UPDATE public."creatorSubscriptions"
  SET "status" = 'active',
      "bachsCheckoutId" = p_checkout_id,
      "startedAt" = v_now,
      "expiresAt" = v_expires_at,
      "billingStatus" = 'renewal_due_manually',
      "updatedAt" = v_now
  WHERE "_id" = v_purchase."_id";

  UPDATE public."creatorFreeTrials"
  SET "status" = 'converted',
      "convertedAt" = v_now,
      "updatedAt" = v_now
  WHERE "userId" = v_purchase."userId"
    AND "status" = 'active';

  IF v_purchase."tier" = 'creator' THEN
    v_priority_weight := 1.25;
    v_tier_name := 'Creator Premium';
  ELSIF v_purchase."tier" = 'priority' THEN
    v_priority_weight := 1.15;
    v_tier_name := 'Priority Verified';
  ELSE
    v_priority_weight := 1.0;
    v_tier_name := 'Standard Verified';
  END IF;

  UPDATE public."users"
  SET "verificationTier" = v_purchase."tier",
      "verificationStatus" = 'active',
      "verificationExpiresAt" = v_expires_at,
      "creatorPriorityWeight" = v_priority_weight,
      "creatorLevel" = CASE
        WHEN v_purchase."tier" = 'creator' AND coalesce("creatorLevel", 0) < 1 THEN 1
        ELSE "creatorLevel"
      END,
      "creatorCategory" = CASE
        WHEN v_purchase."tier" = 'creator' AND ("creatorCategory" IS NULL OR btrim("creatorCategory") = '') THEN 'Content Creator'
        ELSE "creatorCategory"
      END,
      "updatedAt" = v_now
  WHERE "_id" = v_purchase."userId";

  INSERT INTO public."notifications" (
    "_id", "_creationTime", "recipientId", "actorId", "type", "targetExcerpt", "isRead", "createdAt"
  ) VALUES (
    'notif_' || replace(gen_random_uuid()::text, '-', ''),
    v_now,
    v_purchase."userId",
    v_purchase."userId",
    'system_alert',
    'Congratulations! Your account is now ' || v_tier_name || '.',
    false,
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'alreadySettled', false,
    'subscriptionId', v_purchase."_id",
    'tier', v_purchase."tier",
    'expiresAt', v_expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.settle_lalao_creator_subscription(text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_lalao_creator_subscription(text, integer, text) TO service_role;
