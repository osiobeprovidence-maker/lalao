import {
  canManageSubscriptionListing,
  canRecordRoomHeartbeat,
  canReserveSlot,
  validateSubscriptionListingInput,
} from './jointheqHeartbeatPolicy.ts';

export const JOINTHEQ_OPERATIONS = [
  'ensureJointheQPage', 'getJointheQPage', 'getJointheQCatalogue', 'getJointheQMembershipsList',
  'getCRMData', 'createSubscriptionListing', 'updateSubscriptionListing',
  'reserveSlot', 'joinViaWallet', 'attachBachsSubscriptionCheckout',
] as const;

export const JOINTHEQ_HEARTBEAT_OPERATIONS = [
  ...JOINTHEQ_OPERATIONS,
  'recordRoomHeartbeat',
] as const;

export async function handleJointheQHeartbeatOperation(params: {
  operation: string;
  payload: Record<string, unknown>;
  admin: any;
  currentUser: Record<string, unknown> | null;
}): Promise<Response | null> {
  const { operation, payload, admin, currentUser } = params;
  if (!(JOINTHEQ_HEARTBEAT_OPERATIONS as readonly string[]).includes(operation)) return null;
  if (!currentUser || typeof currentUser._id !== 'string') {
    return Response.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  const userId = currentUser._id;
  const userRole = String(currentUser.role || 'user');
  const now = Date.now();

  /* ─── recordRoomHeartbeat ─── */
  if (operation === 'recordRoomHeartbeat') {
    const groupId = typeof payload.groupId === 'string' ? payload.groupId : (typeof payload.roomId === 'string' ? payload.roomId : '');
    if (!groupId) return Response.json({ error: 'Room ID is required.' }, { status: 400 });
    const { data: room } = await admin.from('groupChats').select('*').eq('_id', groupId).maybeSingle();
    const check = canRecordRoomHeartbeat({ userId, room });
    if ('error' in check) return Response.json({ error: check.error }, { status: check.status });
    try {
      await admin.from('eggActivitySessions').insert({
        _id: `hb_${crypto.randomUUID().replace(/-/g, '')}`,
        userId,
        roomId: groupId,
        lastHeartbeatAt: now,
        createdAt: now,
      });
    } catch {
      // Best-effort session insert if schema uses an existing session row.
    }
    return Response.json({ ok: true, recordedAt: now });
  }

  /* ─── JointheQ ─── */
  if (operation === 'getJointheQPage' || operation === 'ensureJointheQPage') {
    const pageId = typeof payload.pageId === 'string' ? payload.pageId : '';
    if (!pageId) return Response.json({ error: 'Page ID is required.' }, { status: 400 });
    const { data: page } = await admin.from('pages').select('*').eq('_id', pageId).maybeSingle();
    if (!page) return Response.json({ error: 'Page not found.' }, { status: 404 });
    if (operation === 'ensureJointheQPage' && !canManageSubscriptionListing(userId, String(page.ownerId || ''), userRole)) {
      return Response.json({ error: 'Only the page owner can enable JointheQ.' }, { status: 403 });
    }
    return Response.json({ ...page, id: page._id });
  }

  if (operation === 'getJointheQCatalogue') {
    const pageId = typeof payload.pageId === 'string' ? payload.pageId : '';
    let query = admin.from('subscriptionListings').select('*').eq('status', 'active').order('createdAt', { ascending: false }).limit(100);
    if (pageId) query = query.eq('pageId', pageId);
    const { data } = await query;
    return Response.json((data ?? []).map((l: any) => ({ ...l, id: l._id })));
  }

  if (operation === 'getJointheQMembershipsList') {
    const { data } = await admin.from('subscriptionMemberships').select('*').eq('userId', userId).order('createdAt', { ascending: false }).limit(100);
    return Response.json((data ?? []).map((m: any) => ({ ...m, id: m._id })));
  }

  if (operation === 'getCRMData') {
    const pageId = typeof payload.pageId === 'string' ? payload.pageId : '';
    if (!pageId) return Response.json({ error: 'Page ID is required.' }, { status: 400 });
    const { data: page } = await admin.from('pages').select('ownerId').eq('_id', pageId).maybeSingle();
    if (!page || !canManageSubscriptionListing(userId, String(page.ownerId || ''), userRole)) {
      return Response.json({ error: 'Only the page owner can view subscription CRM data.' }, { status: 403 });
    }
    const [listingsRes, membershipsRes] = await Promise.all([
      admin.from('subscriptionListings').select('*').eq('pageId', pageId).limit(100),
      admin.from('subscriptionMemberships').select('*').eq('pageId', pageId).limit(200),
    ]);
    return Response.json({
      listings: (listingsRes.data ?? []).map((l: any) => ({ ...l, id: l._id })),
      memberships: (membershipsRes.data ?? []).map((m: any) => ({ ...m, id: m._id })),
    });
  }

  if (operation === 'createSubscriptionListing') {
    const pageId = typeof payload.pageId === 'string' ? payload.pageId : '';
    if (!pageId) return Response.json({ error: 'Page ID is required.' }, { status: 400 });
    const { data: page } = await admin.from('pages').select('ownerId').eq('_id', pageId).maybeSingle();
    if (!page || !canManageSubscriptionListing(userId, String(page.ownerId || ''), userRole)) {
      return Response.json({ error: 'Only the page owner can create subscription listings.' }, { status: 403 });
    }
    const validated = validateSubscriptionListingInput(payload);
    if ('error' in validated) return Response.json({ error: validated.error }, { status: 400 });
    const id = `sublist_${crypto.randomUUID().replace(/-/g, '')}`;
    const record = {
      _id: id,
      pageId,
      ownerId: userId,
      title: validated.title,
      description: typeof payload.description === 'string' ? payload.description.slice(0, 1000) : '',
      platform: typeof payload.platform === 'string' ? payload.platform.slice(0, 80) : null,
      billingCycle: typeof payload.billingCycle === 'string' ? payload.billingCycle : 'monthly',
      pricePerSlot: validated.pricePerSlot,
      totalSlots: validated.totalSlots,
      availableSlots: validated.totalSlots,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    await admin.from('subscriptionListings').insert(record);
    return Response.json({ ...record, id });
  }

  if (operation === 'updateSubscriptionListing') {
    const listingId = typeof payload.listingId === 'string' ? payload.listingId : '';
    if (!listingId) return Response.json({ error: 'Listing ID is required.' }, { status: 400 });
    const { data: listing } = await admin.from('subscriptionListings').select('ownerId').eq('_id', listingId).maybeSingle();
    if (!listing || !canManageSubscriptionListing(userId, String(listing.ownerId || ''), userRole)) {
      return Response.json({ error: 'Only the listing owner can update this listing.' }, { status: 403 });
    }
    const patch: Record<string, unknown> = { updatedAt: now };
    for (const k of ['title', 'description', 'pricePerSlot', 'status', 'totalSlots']) {
      if (payload[k] !== undefined) patch[k] = payload[k];
    }
    await admin.from('subscriptionListings').update(patch).eq('_id', listingId);
    return Response.json({ success: true });
  }

  if (operation === 'reserveSlot') {
    const subscriptionId = typeof payload.subscriptionId === 'string' ? payload.subscriptionId : (typeof payload.listingId === 'string' ? payload.listingId : '');
    if (!subscriptionId) return Response.json({ error: 'Subscription listing ID is required.' }, { status: 400 });
    const { data, error } = await admin.rpc('lalao_jointheq_reserve_slot', {
      p_user_id: userId,
      p_subscription_id: subscriptionId,
      p_now: now,
    });
    if (error) {
      const msg = String(error.message || '');
      if (msg.includes('LISTING_NOT_FOUND')) return Response.json({ error: 'Subscription listing not found.' }, { status: 404 });
      if (msg.includes('LISTING_INACTIVE')) return Response.json({ error: 'This subscription listing is not active.' }, { status: 400 });
      if (msg.includes('NO_SLOTS_AVAILABLE')) return Response.json({ error: 'No slots are currently available.' }, { status: 409 });
      return Response.json({ error: 'Could not reserve slot.' }, { status: 500 });
    }
    return Response.json(data);
  }

  if (operation === 'joinViaWallet') {
    const subscriptionId = typeof payload.subscriptionId === 'string' ? payload.subscriptionId : '';
    if (!subscriptionId) return Response.json({ error: 'Subscription ID is required.' }, { status: 400 });
    const idempotencyKey = typeof payload.idempotencyKey === 'string' && payload.idempotencyKey.trim()
      ? payload.idempotencyKey.trim().slice(0, 120)
      : `JTQ_${userId}_${subscriptionId}_${Math.floor(now / 60000)}`;
    const { data, error } = await admin.rpc('lalao_jointheq_join_via_wallet', {
      p_user_id: userId,
      p_subscription_id: subscriptionId,
      p_idempotency_key: idempotencyKey,
      p_now: now,
    });
    if (error) {
      const msg = String(error.message || '');
      if (msg.includes('LISTING_UNAVAILABLE')) return Response.json({ error: 'Subscription listing not found or inactive.' }, { status: 404 });
      if (msg.includes('INSUFFICIENT_BALANCE')) return Response.json({ error: 'Insufficient wallet balance.' }, { status: 400 });
      return Response.json({ error: 'Could not complete wallet join.' }, { status: 500 });
    }
    return Response.json(data);
  }

  if (operation === 'attachBachsSubscriptionCheckout') {
    const reservationId = typeof payload.reservationId === 'string' ? payload.reservationId : '';
    const reference = typeof payload.reference === 'string' ? payload.reference : '';
    if (!reservationId || !reference) return Response.json({ error: 'Reservation ID and checkout reference are required.' }, { status: 400 });
    const { data: res } = await admin.from('subscriptionReservations').select('userId').eq('_id', reservationId).maybeSingle();
    if (!res || String(res.userId) !== userId) return Response.json({ error: 'Reservation not found or unauthorized.' }, { status: 403 });
    await admin.from('subscriptionReservations').update({ paymentReference: reference, updatedAt: now }).eq('_id', reservationId);
    return Response.json({ success: true });
  }

  return Response.json({ error: 'Unsupported JointheQ operation.' }, { status: 400 });
}
