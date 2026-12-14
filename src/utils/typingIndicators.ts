export const TYPING_STOP_DEBOUNCE_MS = 2500;
export const TYPING_STALE_EXPIRY_MS = 5000;
export const TYPING_BROADCAST_THROTTLE_MS = 1200;

export interface TypingParticipant {
  userId: string;
  name: string;
  avatar?: string;
  updatedAt: number;
}

export interface TypingBroadcastEvent {
  conversationId: string;
  userId: string;
  name: string;
  avatar?: string;
  isTyping: boolean;
  sentAt?: number;
}

/** Map of conversationId -> Map of userId -> TypingParticipant */
export type TypingStateMap = Record<string, Record<string, TypingParticipant>>;

export function applyTypingEvent(
  state: TypingStateMap,
  event: TypingBroadcastEvent,
  currentUserId?: string | null,
  now = Date.now(),
): TypingStateMap {
  if (!event || !event.conversationId || !event.userId) return state;
  // Never display the current user's own typing indicator
  if (currentUserId && event.userId === currentUserId) return state;

  const convId = event.conversationId;
  const existingConv = state[convId] ?? {};

  if (!event.isTyping) {
    if (!existingConv[event.userId]) return state;
    const nextConv = { ...existingConv };
    delete nextConv[event.userId];
    const nextState = { ...state };
    if (Object.keys(nextConv).length === 0) {
      delete nextState[convId];
    } else {
      nextState[convId] = nextConv;
    }
    return nextState;
  }

  const displayName = (event.name || 'Someone').trim() || 'Someone';
  return {
    ...state,
    [convId]: {
      ...existingConv,
      [event.userId]: {
        userId: event.userId,
        name: displayName,
        avatar: event.avatar,
        updatedAt: now,
      },
    },
  };
}

export function pruneExpiredTypingUsers(
  state: TypingStateMap,
  now = Date.now(),
  ttlMs = TYPING_STALE_EXPIRY_MS,
): TypingStateMap {
  let changed = false;
  const nextState: TypingStateMap = {};

  for (const [convId, users] of Object.entries(state)) {
    const nextUsers: Record<string, TypingParticipant> = {};
    let kept = 0;
    for (const [uid, entry] of Object.entries(users)) {
      if (now - entry.updatedAt <= ttlMs) {
        nextUsers[uid] = entry;
        kept += 1;
      } else {
        changed = true;
      }
    }
    if (kept > 0) {
      nextState[convId] = nextUsers;
    } else if (Object.keys(users).length > 0) {
      changed = true;
    }
  }

  return changed ? nextState : state;
}

export function getTypingUsersForConversation(
  state: TypingStateMap,
  conversationId: string | null | undefined,
  now = Date.now(),
  ttlMs = TYPING_STALE_EXPIRY_MS,
): TypingParticipant[] {
  if (!conversationId) return [];
  const convUsers = state[conversationId];
  if (!convUsers) return [];
  return Object.values(convUsers)
    .filter((u) => now - u.updatedAt <= ttlMs)
    .sort((a, b) => a.updatedAt - b.updatedAt);
}

export function formatTypingStatusText(
  typers: TypingParticipant[],
  options?: { compact?: boolean },
): string | null {
  if (!typers || typers.length === 0) return null;
  if (options?.compact && typers.length === 1) {
    const firstName = typers[0].name.split(/\s+/)[0] || typers[0].name;
    return `${firstName} is typing...`;
  }
  if (typers.length === 1) {
    const firstName = typers[0].name.split(/\s+/)[0] || typers[0].name;
    return `${firstName} is typing...`;
  }
  if (typers.length === 2) {
    const first = typers[0].name.split(/\s+/)[0] || typers[0].name;
    const second = typers[1].name.split(/\s+/)[0] || typers[1].name;
    return `${first} and ${second} are typing...`;
  }
  return 'Several people are typing...';
}
