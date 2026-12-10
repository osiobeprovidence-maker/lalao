export function canManageSubscriptionListing(actorId: string, pageOwnerId: string, actorRole?: string): boolean {
  if (!actorId || !pageOwnerId) return false;
  if (actorRole === 'admin' || actorRole === 'superadmin') return true;
  return actorId === pageOwnerId;
}

export function validateSubscriptionListingInput(payload: Record<string, unknown>): {
  ok: true;
  title: string;
  pricePerSlot: number;
  totalSlots: number;
} | { ok: false; error: string } {
  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  const pricePerSlot = Number(payload.pricePerSlot ?? payload.price ?? 0);
  const totalSlots = Number(payload.totalSlots ?? payload.maxSlots ?? 1);
  if (!title) return { ok: false, error: 'Listing title is required.' };
  if (title.length > 150) return { ok: false, error: 'Listing title is too long.' };
  if (!Number.isFinite(pricePerSlot) || pricePerSlot < 0) return { ok: false, error: 'Invalid slot price.' };
  if (!Number.isInteger(totalSlots) || totalSlots < 1 || totalSlots > 1000) {
    return { ok: false, error: 'Total slots must be an integer between 1 and 1000.' };
  }
  return { ok: true, title, pricePerSlot, totalSlots };
}

export function canReserveSlot(params: {
  listingStatus?: string;
  availableSlots: number;
}): { ok: true } | { ok: false; error: string; status: number } {
  if (params.listingStatus !== 'active') {
    return { ok: false, error: 'This subscription listing is not active.', status: 400 };
  }
  if (params.availableSlots <= 0) {
    return { ok: false, error: 'No slots are currently available.', status: 409 };
  }
  return { ok: true };
}

export function canRecordRoomHeartbeat(params: {
  userId: string;
  room: { isChatroom?: boolean; chatroomStatus?: string; creatorId?: string; memberIds?: unknown } | null;
}): { ok: true } | { ok: false; error: string; status: number } {
  const { userId, room } = params;
  if (!room || !room.isChatroom || room.chatroomStatus === 'inactive') {
    return { ok: false, error: 'Room not found or unavailable.', status: 404 };
  }
  const memberIds = Array.isArray(room.memberIds) ? room.memberIds.map(String) : [];
  if (String(room.creatorId ?? '') === userId || memberIds.includes(userId)) {
    return { ok: true };
  }
  return { ok: false, error: 'You are not a member of this room.', status: 403 };
}
