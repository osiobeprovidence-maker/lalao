import {
  canAccessPlumPrivatePhotos,
  canUpdateRoomyInspectionStatus,
  evaluatePlumEligibility,
  validatePlumReportInput,
  validateRoomyListingInput,
} from './plumRoomyPolicy.ts';

export const PLUM_OPERATIONS = [
  'getPlumEligibility', 'listPlumMembers', 'getPlumMemberDetails', 'savePlumProfile',
  'expressPlumInterest', 'sendPlumFlash', 'sendPlumGift', 'togglePlumFavorite',
  'togglePrivatePhotoAccess', 'updatePlumStatus', 'reportPlumMember', 'confirmAge',
] as const;

export const ROOMY_OPERATIONS = [
  'createListing', 'getListing', 'getListings', 'getMyInspections', 'getSavedListings',
  'isListingSaved', 'requestInspection', 'toggleSaveListing', 'updateInspectionStatus',
  'getMyProfile', 'updateProfile', 'ensureRoomyOrganization',
] as const;

export const PLUM_ROOMY_OPERATIONS = [...PLUM_OPERATIONS, ...ROOMY_OPERATIONS] as const;

export async function handlePlumRoomyOperation(params: {
  operation: string;
  payload: Record<string, unknown>;
  admin: any;
  currentUser: Record<string, unknown> | null;
}): Promise<Response | null> {
  const { operation, payload, admin, currentUser } = params;
  if (!(PLUM_ROOMY_OPERATIONS as readonly string[]).includes(operation)) return null;
  if (!currentUser || typeof currentUser._id !== 'string') {
    return Response.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  const userId = currentUser._id;
  const now = Date.now();

  /* ─── PLUM ─── */
  if (operation === 'getPlumEligibility') {
    return Response.json(evaluatePlumEligibility(currentUser));
  }

  if (operation === 'confirmAge') {
    await admin.from('users').update({ plumAgeConfirmed: true, updatedAt: now }).eq('_id', userId);
    return Response.json({ success: true, ageConfirmed: true });
  }

  if (operation === 'listPlumMembers') {
    const elig = evaluatePlumEligibility(currentUser);
    if (!elig.eligible) return Response.json({ error: elig.reason || 'Not eligible for Plum.' }, { status: 403 });
    const { data } = await admin.from('plumProfiles').select('*').neq('status', 'hidden').order('updatedAt', { ascending: false }).limit(100);
    return Response.json((data ?? []).map((p: any) => ({ ...p, id: p._id, privatePhotos: undefined })));
  }

  if (operation === 'getPlumMemberDetails') {
    const elig = evaluatePlumEligibility(currentUser);
    if (!elig.eligible) return Response.json({ error: elig.reason || 'Not eligible for Plum.' }, { status: 403 });
    const targetId = typeof payload.memberId === 'string' ? payload.memberId : (typeof payload.userId === 'string' ? payload.userId : '');
    if (!targetId) return Response.json({ error: 'Member ID is required.' }, { status: 400 });
    const { data: profile } = await admin.from('plumProfiles').select('*').eq('userId', targetId).maybeSingle();
    if (!profile) return Response.json(null);
    const { data: grant } = await admin.from('plumPrivatePhotoAccess').select('_id').eq('ownerId', targetId).eq('viewerId', userId).maybeSingle();
    const canViewPrivate = canAccessPlumPrivatePhotos({ viewerId: userId, profileOwnerId: targetId, hasExplicitGrant: Boolean(grant) });
    return Response.json({
      ...profile,
      id: profile._id,
      hasPrivatePhotoAccess: canViewPrivate,
      privatePhotos: canViewPrivate ? (profile.privatePhotos ?? []) : [],
    });
  }

  if (operation === 'savePlumProfile') {
    const elig = evaluatePlumEligibility(currentUser);
    if (!elig.eligible) return Response.json({ error: elig.reason || 'Age confirmation required.' }, { status: 403 });
    const { data: existing } = await admin.from('plumProfiles').select('_id').eq('userId', userId).maybeSingle();
    const record: Record<string, unknown> = { userId, updatedAt: now };
    for (const k of ['displayName', 'bio', 'gender', 'lookingFor', 'interests', 'city', 'state', 'country', 'photos', 'privatePhotos', 'height', 'occupation']) {
      if (payload[k] !== undefined) record[k] = payload[k];
    }
    if (existing) {
      await admin.from('plumProfiles').update(record).eq('_id', existing._id);
      return Response.json({ ...record, id: existing._id });
    }
    const id = `plum_${crypto.randomUUID().replace(/-/g, '')}`;
    await admin.from('plumProfiles').insert({ _id: id, ...record, status: 'active', createdAt: now });
    return Response.json({ ...record, id });
  }

  if (operation === 'updatePlumStatus') {
    const status = typeof payload.status === 'string' ? payload.status : '';
    if (!['active', 'paused', 'hidden'].includes(status)) return Response.json({ error: 'Invalid Plum status.' }, { status: 400 });
    await admin.from('plumProfiles').update({ status, updatedAt: now }).eq('userId', userId);
    return Response.json({ success: true, status });
  }

  if (operation === 'expressPlumInterest') {
    const targetUserId = typeof payload.targetUserId === 'string' ? payload.targetUserId : '';
    if (!targetUserId || targetUserId === userId) return Response.json({ error: 'Valid target user ID is required.' }, { status: 400 });
    const id = `pi_${crypto.randomUUID().replace(/-/g, '')}`;
    await admin.from('plumInterests').insert({ _id: id, senderId: userId, targetUserId, createdAt: now });
    return Response.json({ success: true, id });
  }

  if (operation === 'sendPlumFlash') {
    const targetUserId = typeof payload.targetUserId === 'string' ? payload.targetUserId : '';
    if (!targetUserId || targetUserId === userId) return Response.json({ error: 'Valid target user ID is required.' }, { status: 400 });
    const id = `pf_${crypto.randomUUID().replace(/-/g, '')}`;
    await admin.from('plumFlashes').insert({ _id: id, senderId: userId, targetUserId, message: typeof payload.message === 'string' ? payload.message.slice(0, 300) : '', createdAt: now });
    return Response.json({ success: true, id });
  }

  if (operation === 'sendPlumGift') {
    const targetUserId = typeof payload.targetUserId === 'string' ? payload.targetUserId : '';
    if (!targetUserId || targetUserId === userId) return Response.json({ error: 'Valid target user ID is required.' }, { status: 400 });
    const id = `pg_${crypto.randomUUID().replace(/-/g, '')}`;
    await admin.from('plumGifts').insert({ _id: id, senderId: userId, targetUserId, giftType: String(payload.giftType || 'rose'), createdAt: now });
    return Response.json({ success: true, id });
  }

  if (operation === 'togglePlumFavorite') {
    const targetUserId = typeof payload.targetUserId === 'string' ? payload.targetUserId : '';
    if (!targetUserId || targetUserId === userId) return Response.json({ error: 'Valid target user ID is required.' }, { status: 400 });
    const { data: existing } = await admin.from('plumFavorites').select('_id').eq('userId', userId).eq('targetUserId', targetUserId).maybeSingle();
    if (existing) {
      await admin.from('plumFavorites').delete().eq('_id', existing._id);
      return Response.json({ favorited: false });
    }
    await admin.from('plumFavorites').insert({ _id: `pfav_${crypto.randomUUID().replace(/-/g, '')}`, userId, targetUserId, createdAt: now });
    return Response.json({ favorited: true });
  }

  if (operation === 'togglePrivatePhotoAccess') {
    const viewerId = typeof payload.viewerId === 'string' ? payload.viewerId : '';
    if (!viewerId || viewerId === userId) return Response.json({ error: 'Valid viewer ID is required.' }, { status: 400 });
    const { data: existing } = await admin.from('plumPrivatePhotoAccess').select('_id').eq('ownerId', userId).eq('viewerId', viewerId).maybeSingle();
    if (existing) {
      await admin.from('plumPrivatePhotoAccess').delete().eq('_id', existing._id);
      return Response.json({ granted: false });
    }
    await admin.from('plumPrivatePhotoAccess').insert({ _id: `ppa_${crypto.randomUUID().replace(/-/g, '')}`, ownerId: userId, viewerId, createdAt: now });
    return Response.json({ granted: true });
  }

  if (operation === 'reportPlumMember') {
    const validated = validatePlumReportInput(payload.targetUserId, payload.reason);
    if ('error' in validated) return Response.json({ error: validated.error }, { status: 400 });
    const id = `prep_${crypto.randomUUID().replace(/-/g, '')}`;
    await admin.from('plumReports').insert({ _id: id, reporterId: userId, targetUserId: validated.targetUserId, reason: validated.reason, status: 'pending', createdAt: now });
    return Response.json({ success: true, id });
  }

  /* ─── ROOMY ─── */
  if (operation === 'getListings') {
    const { data } = await admin.from('roomyListings').select('*').order('createdAt', { ascending: false }).limit(100);
    return Response.json((data ?? []).map((l: any) => ({ ...l, id: l._id })));
  }

  if (operation === 'getListing') {
    const listingId = typeof payload.listingId === 'string' ? payload.listingId : '';
    if (!listingId) return Response.json({ error: 'Listing ID is required.' }, { status: 400 });
    const { data } = await admin.from('roomyListings').select('*').eq('_id', listingId).maybeSingle();
    return Response.json(data ? { ...data, id: data._id } : null);
  }

  if (operation === 'createListing') {
    const validated = validateRoomyListingInput(payload);
    if ('error' in validated) return Response.json({ error: validated.error }, { status: 400 });
    const id = `listing_${crypto.randomUUID().replace(/-/g, '')}`;
    const record: Record<string, unknown> = { _id: id, ownerId: userId, title: validated.title, price: validated.price, status: 'active', createdAt: now, updatedAt: now };
    for (const k of ['description', 'location', 'city', 'state', 'propertyType', 'bedrooms', 'bathrooms', 'amenities', 'images', 'pageId']) {
      if (payload[k] !== undefined) record[k] = payload[k];
    }
    await admin.from('roomyListings').insert(record);
    return Response.json({ ...record, id });
  }

  if (operation === 'toggleSaveListing') {
    const listingId = typeof payload.listingId === 'string' ? payload.listingId : '';
    if (!listingId) return Response.json({ error: 'Listing ID is required.' }, { status: 400 });
    const { data: existing } = await admin.from('roomySaves').select('_id').eq('userId', userId).eq('listingId', listingId).maybeSingle();
    if (existing) {
      await admin.from('roomySaves').delete().eq('_id', existing._id);
      return Response.json({ saved: false });
    }
    await admin.from('roomySaves').insert({ _id: `rsave_${crypto.randomUUID().replace(/-/g, '')}`, userId, listingId, createdAt: now });
    return Response.json({ saved: true });
  }

  if (operation === 'isListingSaved') {
    const listingId = typeof payload.listingId === 'string' ? payload.listingId : '';
    if (!listingId) return Response.json(false);
    const { data } = await admin.from('roomySaves').select('_id').eq('userId', userId).eq('listingId', listingId).maybeSingle();
    return Response.json(Boolean(data));
  }

  if (operation === 'getSavedListings') {
    const { data: saves } = await admin.from('roomySaves').select('listingId').eq('userId', userId).limit(100);
    const ids = (saves ?? []).map((s: any) => String(s.listingId));
    if (ids.length === 0) return Response.json([]);
    const { data } = await admin.from('roomyListings').select('*').in('_id', ids);
    return Response.json((data ?? []).map((l: any) => ({ ...l, id: l._id })));
  }

  if (operation === 'requestInspection') {
    const listingId = typeof payload.listingId === 'string' ? payload.listingId : '';
    if (!listingId) return Response.json({ error: 'Listing ID is required.' }, { status: 400 });
    const { data: listing } = await admin.from('roomyListings').select('ownerId').eq('_id', listingId).maybeSingle();
    if (!listing) return Response.json({ error: 'Listing not found.' }, { status: 404 });
    const id = `insp_${crypto.randomUUID().replace(/-/g, '')}`;
    const record = {
      _id: id,
      listingId,
      requesterId: userId,
      ownerId: listing.ownerId,
      preferredDate: payload.preferredDate ?? null,
      notes: typeof payload.notes === 'string' ? payload.notes.slice(0, 500) : '',
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    await admin.from('roomyInspections').insert(record);
    return Response.json({ ...record, id });
  }

  if (operation === 'getMyInspections') {
    const { data } = await admin.from('roomyInspections').select('*').or(`requesterId.eq.${userId},ownerId.eq.${userId}`).order('createdAt', { ascending: false }).limit(100);
    return Response.json((data ?? []).map((i: any) => ({ ...i, id: i._id })));
  }

  if (operation === 'updateInspectionStatus') {
    const inspectionId = typeof payload.inspectionId === 'string' ? payload.inspectionId : '';
    const nextStatus = typeof payload.status === 'string' ? payload.status : '';
    if (!inspectionId || !nextStatus) return Response.json({ error: 'Inspection ID and status are required.' }, { status: 400 });
    const { data: insp } = await admin.from('roomyInspections').select('*').eq('_id', inspectionId).maybeSingle();
    if (!insp) return Response.json({ error: 'Inspection not found.' }, { status: 404 });
    const check = canUpdateRoomyInspectionStatus({
      actorId: userId,
      requesterId: String(insp.requesterId || ''),
      listingOwnerId: String(insp.ownerId || ''),
      nextStatus,
    });
    if ('error' in check) return Response.json({ error: check.error }, { status: check.status });
    await admin.from('roomyInspections').update({ status: nextStatus, updatedAt: now }).eq('_id', inspectionId);
    return Response.json({ success: true, status: nextStatus });
  }

  if (operation === 'getMyProfile') {
    const { data } = await admin.from('roomyProfiles').select('*').eq('userId', userId).maybeSingle();
    return Response.json(data ? { ...data, id: data._id } : null);
  }

  if (operation === 'updateProfile') {
    const { data: existing } = await admin.from('roomyProfiles').select('_id').eq('userId', userId).maybeSingle();
    const record: Record<string, unknown> = { userId, updatedAt: now };
    for (const k of ['bio', 'budgetMin', 'budgetMax', 'preferredLocations', 'moveInDate', 'lifestyle', 'occupation', 'phone']) {
      if (payload[k] !== undefined) record[k] = payload[k];
    }
    if (existing) {
      await admin.from('roomyProfiles').update(record).eq('_id', existing._id);
      return Response.json({ ...record, id: existing._id });
    }
    const id = `rprof_${crypto.randomUUID().replace(/-/g, '')}`;
    await admin.from('roomyProfiles').insert({ _id: id, ...record, createdAt: now });
    return Response.json({ ...record, id });
  }

  if (operation === 'ensureRoomyOrganization') {
    const { data: existing } = await admin.from('pages').select('*').eq('username', 'roomy').maybeSingle();
    if (existing) return Response.json({ ...existing, id: existing._id });
    return Response.json({ error: 'Roomy organization page not found.' }, { status: 404 });
  }

  return Response.json({ error: 'Unsupported Plum/Roomy operation.' }, { status: 400 });
}
