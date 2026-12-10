import { assertAdminRole, buildAuditLogEntry } from './adminPolicy.ts';

export const ADMIN_WALLET_OPERATIONS = [
  'adminGetBillPaymentSettings', 'adminTestClubKonnectConnection', 'adminUpdateBillPaymentSettings',
  'adjustUserEggPointsAdmin', 'getEggAdminOverview', 'updateEggConfigAdmin',
  'getRewardAnalytics', 'getRewardConfigAdmin', 'getRewardRedemptionsAdmin', 'getAllRewardCatalogue',
  'createReward', 'updateReward', 'archiveReward',
  'approveRedemption', 'rejectRedemption', 'fulfillRedemption', 'updateRewardConfig',
  'getJointheQAdminOverview',
] as const;

export async function handleAdminWalletOperation(params: {
  operation: string;
  payload: Record<string, unknown>;
  admin: any;
  currentUser: Record<string, unknown> | null;
}): Promise<Response | null> {
  const { operation, payload, admin, currentUser } = params;
  if (!(ADMIN_WALLET_OPERATIONS as readonly string[]).includes(operation)) return null;

  const auth = assertAdminRole(currentUser, { requireStrictAdmin: true });
  if ('error' in auth) return Response.json({ error: auth.error }, { status: auth.status });

  const now = Date.now();
  const recordAudit = async (action: string, targetType: string, targetId?: string, metadata?: Record<string, unknown>) => {
    try {
      await admin.from('adminAuditLogs').insert(
        buildAuditLogEntry({ actorId: auth.actorId, action, targetType, targetId, metadata, now }),
      );
    } catch {
      // Best-effort audit persistence.
    }
  };

  if (operation === 'adminGetBillPaymentSettings') {
    const { data } = await admin.from('platformSettings').select('value').eq('key', 'bill_payment_settings').maybeSingle();
    let parsed: Record<string, unknown> = {};
    if (typeof data?.value === 'string') {
      try { parsed = JSON.parse(data.value); } catch { parsed = {}; }
    }
    return Response.json(parsed);
  }

  if (operation === 'adminUpdateBillPaymentSettings') {
    await admin.from('platformSettings').upsert({ key: 'bill_payment_settings', value: JSON.stringify(payload), updatedAt: now }, { onConflict: 'key' });
    await recordAudit('update_bill_payment_settings', 'platform_settings', 'bill_payment_settings');
    return Response.json({ success: true });
  }

  if (operation === 'adminTestClubKonnectConnection') {
    const env = (globalThis as typeof globalThis & { Deno?: { env: { get(n: string): string | undefined } } }).Deno?.env;
    const configured = Boolean(env?.get('CLUBKONNECT_USER_ID') && env?.get('CLUBKONNECT_API_KEY'));
    return Response.json({ ok: configured, message: configured ? 'ClubKonnect credentials configured.' : 'ClubKonnect credentials not configured.' });
  }

  if (operation === 'getRewardConfigAdmin') {
    const { data } = await admin.from('platformSettings').select('value').eq('key', 'reward_config').maybeSingle();
    let parsed: Record<string, unknown> = {};
    if (typeof data?.value === 'string') {
      try { parsed = JSON.parse(data.value); } catch { parsed = {}; }
    }
    return Response.json(parsed);
  }

  if (operation === 'updateRewardConfig' || operation === 'updateEggConfigAdmin') {
    const key = operation === 'updateRewardConfig' ? 'reward_config' : 'egg_config';
    await admin.from('platformSettings').upsert({ key, value: JSON.stringify(payload), updatedAt: now }, { onConflict: 'key' });
    await recordAudit(operation, 'platform_settings', key);
    return Response.json({ success: true });
  }

  if (operation === 'getRewardRedemptionsAdmin') {
    const { data } = await admin.from('rewardRedemptions').select('*').order('createdAt', { ascending: false }).limit(200);
    return Response.json((data ?? []).map((r: any) => ({ ...r, id: r._id })));
  }

  if (operation === 'approveRedemption' || operation === 'rejectRedemption' || operation === 'fulfillRedemption') {
    const redemptionId = typeof payload.redemptionId === 'string' ? payload.redemptionId : '';
    if (!redemptionId) return Response.json({ error: 'Redemption ID is required.' }, { status: 400 });
    const statusMap: Record<string, string> = {
      approveRedemption: 'approved',
      rejectRedemption: 'rejected',
      fulfillRedemption: 'fulfilled',
    };
    const nextStatus = statusMap[operation];
    await admin.from('rewardRedemptions').update({ status: nextStatus, reviewedBy: auth.actorId, updatedAt: now }).eq('_id', redemptionId);
    await recordAudit(operation, 'reward_redemption', redemptionId, { nextStatus });
    return Response.json({ success: true });
  }

  if (operation === 'getAllRewardCatalogue') {
    const { data } = await admin.from('rewardItems').select('*').order('createdAt', { ascending: false }).limit(200);
    return Response.json((data ?? []).map((r: any) => ({ ...r, id: r._id })));
  }

  if (operation === 'createReward') {
    const title = typeof payload.title === 'string' ? payload.title.trim() : '';
    if (!title) return Response.json({ error: 'Reward title is required.' }, { status: 400 });
    const id = `reward_${crypto.randomUUID().replace(/-/g, '')}`;
    const record: Record<string, unknown> = { _id: id, title, status: 'active', createdAt: now, updatedAt: now };
    for (const k of ['description', 'pointsCost', 'category', 'imageUrl', 'stock', 'isActive']) {
      if (payload[k] !== undefined) record[k] = payload[k];
    }
    await admin.from('rewardItems').insert(record);
    await recordAudit('create_reward', 'reward_item', id, { title });
    return Response.json({ ...record, id });
  }

  if (operation === 'updateReward' || operation === 'archiveReward') {
    const rewardId = typeof payload.rewardId === 'string' ? payload.rewardId : '';
    if (!rewardId) return Response.json({ error: 'Reward ID is required.' }, { status: 400 });
    const patch: Record<string, unknown> = { updatedAt: now };
    if (operation === 'archiveReward') {
      patch.status = 'archived';
    } else {
      for (const k of ['title', 'description', 'pointsCost', 'category', 'imageUrl', 'stock', 'status', 'isActive']) {
        if (payload[k] !== undefined) patch[k] = payload[k];
      }
    }
    await admin.from('rewardItems').update(patch).eq('_id', rewardId);
    await recordAudit(operation, 'reward_item', rewardId);
    return Response.json({ success: true });
  }

  if (operation === 'adjustUserEggPointsAdmin') {
    const userId = typeof payload.userId === 'string' ? payload.userId : '';
    const amount = Number(payload.amount ?? 0);
    if (!userId || !Number.isFinite(amount) || amount === 0) {
      return Response.json({ error: 'Valid user ID and non-zero amount are required.' }, { status: 400 });
    }
    await recordAudit('adjust_user_egg_points', 'user', userId, { amount, reason: payload.reason ?? null });
    return Response.json({ success: true });
  }

  if (operation === 'getRewardAnalytics') {
    const [totalRes, pendingRes] = await Promise.all([
      admin.from('rewardRedemptions').select('_id', { count: 'exact', head: true }),
      admin.from('rewardRedemptions').select('_id', { count: 'exact', head: true }).eq('status', 'pending'),
    ]);
    if (totalRes.error || pendingRes.error) return Response.json({ error: 'Could not load reward analytics.' }, { status: 500 });
    return Response.json({ totalRedemptions: totalRes.count ?? 0, pendingRedemptions: pendingRes.count ?? 0 });
  }
  if (operation === 'getEggAdminOverview') {
    return Response.json(
      { error: 'Egg admin overview is blocked: eggUserAccounts and eggTransactions tables are not yet defined in Supabase migrations.' },
      { status: 501 },
    );
  }
  if (operation === 'getJointheQAdminOverview') {
    const [listingsRes, memsRes] = await Promise.all([
      admin.from('subscriptionListings').select('_id', { count: 'exact', head: true }),
      admin.from('subscriptionMemberships').select('_id', { count: 'exact', head: true }),
    ]);
    if (listingsRes.error || memsRes.error) return Response.json({ error: 'Could not load JointheQ overview.' }, { status: 500 });
    return Response.json({ totalListings: listingsRes.count ?? 0, totalMemberships: memsRes.count ?? 0 });
  }

  return Response.json({ error: 'Unsupported admin wallet operation.' }, { status: 400 });
}
