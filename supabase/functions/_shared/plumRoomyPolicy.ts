export function evaluatePlumEligibility(user: Record<string, unknown> | null): {
  eligible: boolean;
  ageConfirmed: boolean;
  reason?: string;
} {
  if (!user || typeof user._id !== 'string' || !user._id) {
    return { eligible: false, ageConfirmed: false, reason: 'Authentication required.' };
  }
  if (user.isSuspended) {
    return { eligible: false, ageConfirmed: Boolean(user.plumAgeConfirmed), reason: 'Account is suspended.' };
  }
  const ageConfirmed = Boolean(user.plumAgeConfirmed || user.ageConfirmed);
  return {
    eligible: ageConfirmed,
    ageConfirmed,
    reason: ageConfirmed ? undefined : 'Age confirmation (18+) is required to use Plum.',
  };
}

export function canAccessPlumPrivatePhotos(params: {
  viewerId: string;
  profileOwnerId: string;
  hasExplicitGrant: boolean;
}): boolean {
  if (!params.viewerId || !params.profileOwnerId) return false;
  if (params.viewerId === params.profileOwnerId) return true;
  return Boolean(params.hasExplicitGrant);
}

export function validatePlumReportInput(targetUserId: unknown, reason: unknown): { ok: true; targetUserId: string; reason: string } | { ok: false; error: string } {
  const target = typeof targetUserId === 'string' ? targetUserId.trim() : '';
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (!target) return { ok: false, error: 'Target member ID is required.' };
  if (!text) return { ok: false, error: 'Report reason is required.' };
  if (text.length > 500) return { ok: false, error: 'Report reason is too long.' };
  return { ok: true, targetUserId: target, reason: text };
}

export function validateRoomyListingInput(payload: Record<string, unknown>): { ok: true; title: string; price: number } | { ok: false; error: string } {
  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  const price = Number(payload.price ?? 0);
  if (!title) return { ok: false, error: 'Listing title is required.' };
  if (title.length > 150) return { ok: false, error: 'Listing title is too long.' };
  if (!Number.isFinite(price) || price < 0) return { ok: false, error: 'Listing price must be a valid non-negative number.' };
  return { ok: true, title, price };
}

export function canManageRoomyListing(actorId: string, listingOwnerId: string, actorRole?: string): boolean {
  if (!actorId || !listingOwnerId) return false;
  if (actorRole === 'admin' || actorRole === 'superadmin') return true;
  return actorId === listingOwnerId;
}

export function canUpdateRoomyInspectionStatus(params: {
  actorId: string;
  requesterId: string;
  listingOwnerId: string;
  nextStatus: string;
}): { ok: true } | { ok: false; error: string; status: number } {
  const { actorId, requesterId, listingOwnerId, nextStatus } = params;
  const allowed = new Set(['pending', 'approved', 'rejected', 'cancelled', 'completed']);
  if (!allowed.has(nextStatus)) {
    return { ok: false, error: 'Invalid inspection status.', status: 400 };
  }
  if (actorId === listingOwnerId) return { ok: true };
  if (actorId === requesterId && nextStatus === 'cancelled') return { ok: true };
  return { ok: false, error: 'You are not authorized to update this inspection status.', status: 403 };
}
