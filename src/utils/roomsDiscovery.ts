export const ROOMS_2_CATEGORIES: readonly string[] = [
  'All',
  'General',
  'Social',
  'Entertainment',
  'Music',
  'Sports',
  'Football',
  'Technology',
  'Gaming',
  'Relationships',
  'Education',
  'Business',
  'Nigerian Discussions',
] as const;

export type RoomsDiscoveryTab = 'discover' | 'active_now' | 'my_rooms';

export interface DiscoverableRoom {
  id: string;
  name: string;
  description?: string;
  category?: string;
  memberCount?: number;
  onlineMemberCount?: number;
  isMember?: boolean;
  ownerId?: string;
  hostUsername?: string;
  chatroomStatus?: 'active' | 'inactive' | string;
  visibility?: 'public' | 'private' | 'event' | string;
  requiresJoinApproval?: boolean;
  lastMessageAt?: number;
  recentMessageCount?: number;
  isArchived?: boolean;
  moderationStatus?: string;
}

function isRoomSafeForDiscovery(room: DiscoverableRoom): boolean {
  if (room.isArchived) return false;
  const mod = (room.moderationStatus || 'approved').toLowerCase();
  if (mod === 'removed' || mod === 'hidden' || mod === 'suspended' || mod === 'closed') {
    return false;
  }
  return true;
}

/**
 * Activity-based ranking for Rooms 2.0:
 * Prioritizes real-time online participants, recent message activity, and user interest affinity
 * instead of ranking purely by total membership.
 */
export function rankRoomsByActivity<T extends DiscoverableRoom>(
  rooms: T[],
  userInterests: string[] = [],
): T[] {
  const interestSet = new Set(userInterests.map((i) => i.trim().toLowerCase()).filter(Boolean));
  const now = Date.now();
  const seen = new Set<string>();
  const scored: Array<{ room: T; score: number; index: number }> = [];

  for (let i = 0; i < rooms.length; i++) {
    const room = rooms[i];
    if (!room.id || seen.has(room.id)) continue;
    seen.add(room.id);
    if (!isRoomSafeForDiscovery(room)) continue;

    const online = Math.max(0, Number(room.onlineMemberCount) || 0);
    const recentMsgs = Math.max(0, Number(room.recentMessageCount) || 0);
    const members = Math.max(0, Number(room.memberCount) || 0);

    // Online participants and recent activity carry the primary weight
    const onlineScore = online > 0 ? 30 + Math.log1p(online) * 18 : 0;
    const messageActivityScore = Math.log1p(Math.min(recentMsgs, 200)) * 12;

    // Recency bonus if a message was sent within the last 6 hours
    let recencyBonus = 0;
    if (typeof room.lastMessageAt === 'number' && room.lastMessageAt > 0) {
      const ageHours = Math.max(0, (now - room.lastMessageAt) / 3_600_000);
      if (ageHours <= 1) recencyBonus = 20;
      else if (ageHours <= 6) recencyBonus = 10;
    }

    const catLower = (room.category || '').trim().toLowerCase();
    const interestBonus = catLower && interestSet.has(catLower) ? 12 : 0;

    // Total membership is a small logarithmic tie-breaker, never the dominant factor
    const membershipTieBreaker = Math.log1p(members) * 2;
    const inactivePenalty = room.chatroomStatus === 'inactive' ? -25 : 0;

    scored.push({
      room,
      score:
        onlineScore
        + messageActivityScore
        + recencyBonus
        + interestBonus
        + membershipTieBreaker
        + inactivePenalty,
      index: i,
    });
  }

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((s) => s.room);
}

/**
 * Active Now: strictly returns rooms with at least 1 active online participant.
 * Never classifies rooms with 0 active participants as actively chatting.
 */
export function filterActiveNowRooms<T extends DiscoverableRoom>(
  rooms: T[],
  userInterests: string[] = [],
): T[] {
  const active = rooms.filter(
    (room) =>
      isRoomSafeForDiscovery(room)
      && room.chatroomStatus !== 'inactive'
      && (Number(room.onlineMemberCount) || 0) > 0,
  );
  return rankRoomsByActivity(active, userInterests);
}

/**
 * My Rooms: returns rooms the user has joined, created, or recently visited (deduplicated).
 */
export function filterMyRooms<T extends DiscoverableRoom>(
  rooms: T[],
  currentUserId?: string,
  recentRoomIds: string[] = [],
): T[] {
  const recentSet = new Set(recentRoomIds);
  const seen = new Set<string>();
  return rooms.filter((room) => {
    if (!room.id || seen.has(room.id)) return false;
    const isJoined = Boolean(room.isMember);
    const isOwner = Boolean(currentUserId && room.ownerId === currentUserId);
    const isRecent = recentSet.has(room.id);
    if (!isJoined && !isOwner && !isRecent) return false;
    seen.add(room.id);
    return true;
  });
}

/**
 * Discover: returns public/event rooms filtered by category & search, ranked by activity.
 */
export function filterDiscoverRooms<T extends DiscoverableRoom>(
  rooms: T[],
  options: {
    category?: string;
    search?: string;
    userInterests?: string[];
  } = {},
): T[] {
  const targetCat = (options.category || 'All').trim().toLowerCase();
  const q = (options.search || '').trim().toLowerCase();

  const filtered = rooms.filter((room) => {
    if (!isRoomSafeForDiscovery(room)) return false;
    if ((room.visibility || 'public').toLowerCase() === 'private') return false;
    if (targetCat !== 'all' && targetCat.length > 0) {
      const cat = (room.category || 'General').trim().toLowerCase();
      if (cat !== targetCat && !cat.includes(targetCat)) return false;
    }
    if (q.length > 0) {
      const hay = `${room.name || ''} ${room.description || ''} ${room.category || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return rankRoomsByActivity(filtered, options.userInterests || []);
}
