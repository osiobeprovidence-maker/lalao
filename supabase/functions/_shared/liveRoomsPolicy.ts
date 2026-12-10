export type RoomRole = 'owner' | 'admin' | 'moderator' | 'member' | null;

export const TOPIC_EXTENSION_MS = 24 * 60 * 60 * 1000;
export const ROOM_STATUS_TTL_MS = 24 * 60 * 60 * 1000;

export function canAccessLiveRoom(params: {
  userId: string;
  room: {
    isChatroom?: boolean;
    chatroomStatus?: string;
    creatorId?: string;
    memberIds?: unknown;
  } | null;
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

export function canModerateLiveRoom(role: RoomRole, globalRole?: string): boolean {
  if (globalRole === 'admin' || globalRole === 'superadmin') return true;
  return role === 'owner' || role === 'admin' || role === 'moderator';
}

export function validateRoomTopicInput(title: unknown, description?: unknown): { ok: true; title: string; description?: string } | { ok: false; error: string } {
  const trimmed = typeof title === 'string' ? title.trim() : '';
  if (!trimmed) return { ok: false, error: 'Topic title is required.' };
  if (trimmed.length > 120) return { ok: false, error: 'Topic title is too long (max 120 characters).' };
  const desc = typeof description === 'string' ? description.trim() : undefined;
  if (desc && desc.length > 500) return { ok: false, error: 'Topic description is too long (max 500 characters).' };
  return { ok: true, title: trimmed, description: desc || undefined };
}

export function validateRoomStatusInput(text: unknown, mediaUrl?: unknown): { ok: true; text: string; mediaUrl?: string } | { ok: false; error: string } {
  const trimmed = typeof text === 'string' ? text.trim() : '';
  const url = typeof mediaUrl === 'string' && mediaUrl.trim() ? mediaUrl.trim() : undefined;
  if (!trimmed && !url) return { ok: false, error: 'Status text or media is required.' };
  if (trimmed.length > 500) return { ok: false, error: 'Status text is too long (max 500 characters).' };
  return { ok: true, text: trimmed, mediaUrl: url };
}

export function isLiveRoomMessageVisible(params: {
  message: {
    expiresAt?: number;
    expiredAt?: number;
    pinnedAt?: number;
    topicId?: string;
  };
  isMentionedRecipient: boolean;
  isActiveTopic?: boolean;
  now?: number;
}): boolean {
  const { message, isMentionedRecipient, isActiveTopic, now = Date.now() } = params;
  if (message.pinnedAt) return true;
  if (message.topicId && isActiveTopic) return true;
  const expired = message.expiredAt !== undefined || (message.expiresAt !== undefined && now >= message.expiresAt);
  if (expired) return isMentionedRecipient;
  return true;
}
