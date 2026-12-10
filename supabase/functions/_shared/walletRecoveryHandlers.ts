export const WALLET_RECOVERY_OPERATIONS = [
  // Ads / Campaigns
  'createCampaign', 'initializeCampaignPayment',
  // Payments / Subscriptions
  'initializeBachsPayment', 'cancelSubscriptionRenewal',
  'getMyMemberships', 'getMySubscriptions', 'getPageSubscriptions',
  'getPaymentHistory', 'seedSamplePaymentHistory',
  // Rewards / Referrals
  'claimReward', 'ensureMyReferralCode', 'ensureRewardsReady', 'getMyReferralCode',
  'getReferralRelationships', 'getRewardCatalogue', 'getUserReferralCode',
  'getUserRewardBalance', 'getUserRewardRedemptions', 'registerReferral',
  // Eggs
  'ensureEggAccount', 'getMyEggRedemptions', 'getMyEggStatus', 'getMyEggTransactions', 'redeemEggReward',
] as const;

const BACHS_LIVE_URL = 'https://api.bachs.io';
const BACHS_SANDBOX_URL = 'https://sandbox-api.bachs.io';

function getBachsConfig() {
  const env = (globalThis as typeof globalThis & { Deno?: { env: { get(n: string): string | undefined } } }).Deno?.env;
  const apiKey = env?.get('BACHS_SECRET_KEY') || env?.get('BACHS_API_KEY') || '';
  const mode = env?.get('BACHS_MODE') === 'live' ? 'live' : 'sandbox';
  return { apiKey, baseUrl: mode === 'live' ? BACHS_LIVE_URL : BACHS_SANDBOX_URL };
}

export async function handleWalletRecoveryOperation(params: {
  operation: string;
  payload: Record<string, unknown>;
  admin: any;
  currentUser: Record<string, unknown> | null;
}): Promise<Response | null> {
  const { operation, payload, admin, currentUser } = params;
  if (!(WALLET_RECOVERY_OPERATIONS as readonly string[]).includes(operation)) return null;
  if (!currentUser || typeof currentUser._id !== 'string') {
    return Response.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  const userId = currentUser._id;
  const now = Date.now();

  /* ─── Ads / Campaigns ─── */
  if (operation === 'createCampaign') {
    const title = typeof payload.title === 'string' ? payload.title.trim() : '';
    const budget = Number(payload.budget ?? payload.totalBudget ?? 0);
    if (!title || title.length > 150) return Response.json({ error: 'Valid campaign title is required.' }, { status: 400 });
    if (!Number.isFinite(budget) || budget <= 0) return Response.json({ error: 'Valid positive budget is required.' }, { status: 400 });
    const id = `camp_${crypto.randomUUID().replace(/-/g, '')}`;
    const record = {
      _id: id,
      advertiserId: userId,
      title,
      description: typeof payload.description === 'string' ? payload.description.slice(0, 1000) : '',
      mediaUrl: typeof payload.mediaUrl === 'string' ? payload.mediaUrl : null,
      mediaType: typeof payload.mediaType === 'string' ? payload.mediaType : 'image',
      targetUrl: typeof payload.targetUrl === 'string' ? payload.targetUrl : null,
      placement: typeof payload.placement === 'string' ? payload.placement : 'feed',
      roomId: typeof payload.roomId === 'string' ? payload.roomId : null,
      budget,
      spent: 0,
      status: 'pending_payment',
      createdAt: now,
      updatedAt: now,
    };
    const { error: insertErr } = await admin.from('adCampaigns').insert(record);
    if (insertErr) return Response.json({ error: 'Could not create campaign.' }, { status: 500 });
    return Response.json({ ...record, id });
  }

  if (operation === 'initializeCampaignPayment' || operation === 'initializeBachsPayment') {
    const amount = Number(payload.amount ?? 0);
    if (!Number.isFinite(amount) || amount < 100) {
      return Response.json({ error: 'Minimum payment amount is ₦100.' }, { status: 400 });
    }
    const prefix = operation === 'initializeCampaignPayment' ? 'BACHS_AD_' : 'BACHS_PAY_';
    const reference = typeof payload.reference === 'string' && payload.reference.startsWith(prefix)
      ? payload.reference
      : `${prefix}${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

    if (operation === 'initializeCampaignPayment') {
      const campaignId = typeof payload.campaignId === 'string' ? payload.campaignId : '';
      if (!campaignId) return Response.json({ error: 'Campaign ID is required.' }, { status: 400 });
      const { data: camp } = await admin.from('adCampaigns').select('advertiserId,paymentReference').eq('_id', campaignId).maybeSingle();
      if (!camp || String(camp.advertiserId) !== userId) {
        return Response.json({ error: 'Campaign not found or unauthorized.' }, { status: 403 });
      }
      const { error: campErr } = await admin.from('adCampaigns').update({ paymentReference: reference, updatedAt: now }).eq('_id', campaignId);
      if (campErr) return Response.json({ error: 'Could not attach payment reference to campaign.' }, { status: 500 });
    }

    const { apiKey, baseUrl } = getBachsConfig();
    if (!apiKey) return Response.json({ error: 'BACHS payment gateway is not configured.' }, { status: 503 });
    const res = await fetch(`${baseUrl}/v1/checkout/sessions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount,
        currency: 'NGN',
        reference,
        customer_email: typeof currentUser.email === 'string' ? currentUser.email : undefined,
        metadata: { userId, operation, campaignId: payload.campaignId ?? null },
      }),
    });
    if (!res.ok) return Response.json({ error: 'Could not initialize BACHS payment.' }, { status: 502 });
    const data = await res.json();
    return Response.json({ reference, checkoutUrl: data.checkout_url ?? data.url ?? null, sessionId: data.id ?? null });
  }

  /* ─── Payments / Subscriptions ─── */
  if (operation === 'getPaymentHistory') {
    const { data } = await admin.from('walletTransactions').select('*').eq('userId', userId).order('createdAt', { ascending: false }).limit(200);
    return Response.json((data ?? []).map((t: any) => ({ ...t, id: t._id })));
  }

  if (operation === 'seedSamplePaymentHistory') {
    if (currentUser.role !== 'admin' && currentUser.role !== 'superadmin') {
      return Response.json({ error: 'Admin authorization required.' }, { status: 403 });
    }
    return Response.json({ seeded: 0 });
  }

  if (operation === 'getMySubscriptions' || operation === 'getMyMemberships') {
    const { data } = await admin.from('subscriptionMemberships').select('*').eq('userId', userId).order('createdAt', { ascending: false }).limit(100);
    return Response.json((data ?? []).map((m: any) => ({ ...m, id: m._id })));
  }

  if (operation === 'getPageSubscriptions') {
    const pageId = typeof payload.pageId === 'string' ? payload.pageId : '';
    if (!pageId) return Response.json({ error: 'Page ID is required.' }, { status: 400 });
    const { data } = await admin.from('subscriptionListings').select('*').eq('pageId', pageId).eq('status', 'active').limit(50);
    return Response.json((data ?? []).map((l: any) => ({ ...l, id: l._id })));
  }

  if (operation === 'cancelSubscriptionRenewal') {
    const membershipId = typeof payload.membershipId === 'string' ? payload.membershipId : (typeof payload.subscriptionId === 'string' ? payload.subscriptionId : '');
    if (!membershipId) return Response.json({ error: 'Membership ID is required.' }, { status: 400 });
    const { data: mem } = await admin.from('subscriptionMemberships').select('userId').eq('_id', membershipId).maybeSingle();
    if (!mem || String(mem.userId) !== userId) return Response.json({ error: 'Subscription not found or unauthorized.' }, { status: 403 });
    const { error: cancelErr } = await admin.from('subscriptionMemberships').update({ autoRenew: false, cancelAtPeriodEnd: true, updatedAt: now }).eq('_id', membershipId);
    if (cancelErr) return Response.json({ error: 'Could not cancel subscription renewal.' }, { status: 500 });
    return Response.json({ success: true });
  }

  /* ─── Rewards / Referrals ─── */
  if (operation === 'getRewardCatalogue') {
    const { data } = await admin.from('rewardItems').select('*').eq('status', 'active').order('createdAt', { ascending: false }).limit(100);
    return Response.json((data ?? []).map((r: any) => ({ ...r, id: r._id })));
  }

  if (operation === 'getUserRewardBalance') {
    const [userRes, redemptionsRes] = await Promise.all([
      admin.from('users').select('rewardPoints').eq('_id', userId).maybeSingle(),
      admin.from('rewardRedemptions').select('pointsCost,status').eq('userId', userId).limit(500),
    ]);
    const availablePoints = Number(userRes.data?.rewardPoints ?? 0);
    let pendingPoints = 0;
    let totalRedeemed = 0;
    for (const r of redemptionsRes.data ?? []) {
      const cost = Number((r as any).pointsCost ?? 0);
      if ((r as any).status === 'pending' || (r as any).status === 'approved') pendingPoints += cost;
      else if ((r as any).status === 'fulfilled') totalRedeemed += cost;
    }
    const lifetimePoints = availablePoints + totalRedeemed;
    return Response.json({
      balance: availablePoints,
      availablePoints,
      pendingPoints,
      totalEarned: lifetimePoints,
      totalRedeemed,
      lifetimePoints,
    });
  }

  if (operation === 'getUserRewardRedemptions') {
    const { data } = await admin.from('rewardRedemptions').select('*').eq('userId', userId).order('createdAt', { ascending: false }).limit(100);
    return Response.json((data ?? []).map((r: any) => ({ ...r, id: r._id })));
  }

  if (operation === 'claimReward') {
    const rewardId = typeof payload.rewardId === 'string' ? payload.rewardId : '';
    if (!rewardId) return Response.json({ error: 'Reward ID is required.' }, { status: 400 });
    const { data, error } = await admin.rpc('lalao_claim_reward', {
      p_user_id: userId,
      p_reward_id: rewardId,
      p_now: now,
    });
    if (error) {
      const msg = String(error.message || '');
      if (msg.includes('REWARD_NOT_FOUND')) return Response.json({ error: 'Reward not found or unavailable.' }, { status: 404 });
      if (msg.includes('INSUFFICIENT_BALANCE')) return Response.json({ error: 'Insufficient reward points.' }, { status: 400 });
      return Response.json({ error: 'Could not claim reward.' }, { status: 500 });
    }
    return Response.json(data);
  }

  if (operation === 'ensureRewardsReady') {
    return Response.json({ ready: true });
  }

  if (operation === 'getMyReferralCode' || operation === 'getUserReferralCode' || operation === 'ensureMyReferralCode') {
    const code = typeof currentUser.referralCode === 'string' && currentUser.referralCode
      ? currentUser.referralCode
      : `LALAO-${userId.slice(-6).toUpperCase()}`;
    if (operation === 'ensureMyReferralCode' && !currentUser.referralCode) {
      const { error: refErr } = await admin.from('users').update({ referralCode: code, updatedAt: now }).eq('_id', userId);
      if (refErr) return Response.json({ error: 'Could not save referral code.' }, { status: 500 });
    }
    return Response.json({ code });
  }

  if (operation === 'getReferralRelationships') {
    const { data } = await admin.from('users').select('_id,name,username,avatarUrl,createdAt').eq('referredBy', userId).limit(100);
    return Response.json((data ?? []).map((u: any) => ({ ...u, id: u._id })));
  }

  if (operation === 'registerReferral') {
    const code = typeof payload.code === 'string' ? payload.code.trim() : '';
    if (!code) return Response.json({ error: 'Referral code is required.' }, { status: 400 });
    if (currentUser.referredBy) return Response.json({ error: 'Referral already registered.' }, { status: 409 });
    const { data: referrer } = await admin.from('users').select('_id').eq('referralCode', code).maybeSingle();
    if (!referrer || String(referrer._id) === userId) return Response.json({ error: 'Invalid referral code.' }, { status: 400 });
    const { error: regErr } = await admin.from('users').update({ referredBy: referrer._id, updatedAt: now }).eq('_id', userId);
    if (regErr) return Response.json({ error: 'Could not register referral.' }, { status: 500 });
    return Response.json({ success: true });
  }

  /* ─── Eggs ─── */
  if (operation === 'ensureEggAccount' || operation === 'getMyEggStatus') {
    const { data: acc } = await admin.from('eggUserAccounts').select('*').eq('userId', userId).maybeSingle();
    if (acc) return Response.json({ ...acc, id: acc._id });
    if (operation === 'getMyEggStatus') return Response.json({ userId, balance: 0, totalEarned: 0 });
    const id = `egg_${crypto.randomUUID().replace(/-/g, '')}`;
    const record = { _id: id, userId, balance: 0, totalEarned: 0, createdAt: now, updatedAt: now };
    const { error: eggErr } = await admin.from('eggUserAccounts').insert(record);
    if (eggErr) return Response.json({ error: 'Could not initialize Egg account.' }, { status: 500 });
    return Response.json({ ...record, id });
  }

  if (operation === 'getMyEggTransactions') {
    const { data } = await admin.from('eggTransactions').select('*').eq('userId', userId).order('createdAt', { ascending: false }).limit(100);
    return Response.json((data ?? []).map((t: any) => ({ ...t, id: t._id })));
  }

  if (operation === 'getMyEggRedemptions') {
    const { data } = await admin.from('eggRedemptions').select('*').eq('userId', userId).order('createdAt', { ascending: false }).limit(100);
    return Response.json((data ?? []).map((r: any) => ({ ...r, id: r._id })));
  }

  if (operation === 'redeemEggReward') {
    const rewardId = typeof payload.rewardId === 'string' ? payload.rewardId : '';
    if (!rewardId) return Response.json({ error: 'Reward ID is required.' }, { status: 400 });
    const { data, error } = await admin.rpc('lalao_redeem_egg_reward', {
      p_user_id: userId,
      p_reward_id: rewardId,
      p_now: now,
    });
    if (error) {
      const msg = String(error.message || '');
      if (msg.includes('REWARD_NOT_FOUND')) return Response.json({ error: 'Reward not found or unavailable.' }, { status: 404 });
      if (msg.includes('INSUFFICIENT_BALANCE')) return Response.json({ error: 'Insufficient Egg balance.' }, { status: 400 });
      return Response.json({ error: 'Could not redeem Egg reward.' }, { status: 500 });
    }
    return Response.json(data);
  }

  return Response.json({ error: 'Unsupported wallet recovery operation.' }, { status: 400 });
}
