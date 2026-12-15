export const PRESENCE_HEARTBEAT_INTERVAL_MS = 25_000;
export const PRESENCE_EXPIRY_TTL_MS = 65_000;

export interface PresenceSession {
  userId: string;
  sessionId: string;
  lastHeartbeatAt: number;
}

export interface PresenceStoreState {
  sessionsByUser: Record<string, Record<string, PresenceSession>>;
  lastSeenByUser: Record<string, number>;
}

export function createEmptyPresenceState(): PresenceStoreState {
  return {
    sessionsByUser: {},
    lastSeenByUser: {},
  };
}

/**
 * Register or renew a single authenticated device/tab session.
 * Rejects unauthenticated/empty userId or sessionId so false presence can never be published.
 */
export function registerPresenceSession(
  state: PresenceStoreState,
  params: { userId?: string | null; sessionId?: string | null; now?: number },
): PresenceStoreState {
  const userId = typeof params.userId === 'string' ? params.userId.trim() : '';
  const sessionId = typeof params.sessionId === 'string' ? params.sessionId.trim() : '';
  if (!userId || !sessionId) return state;

  const now = params.now ?? Date.now();
  const existingUserSessions = state.sessionsByUser[userId] ?? {};
  return {
    ...state,
    sessionsByUser: {
      ...state.sessionsByUser,
      [userId]: {
        ...existingUserSessions,
        [sessionId]: {
          userId,
          sessionId,
          lastHeartbeatAt: now,
        },
      },
    },
  };
}

/**
 * Disconnect a single device/tab session.
 * If another active session remains for the same user, the user stays ONLINE.
 * When the last session disconnects, records lastSeenAt.
 */
export function unregisterPresenceSession(
  state: PresenceStoreState,
  params: { userId?: string | null; sessionId?: string | null; now?: number },
): PresenceStoreState {
  const userId = typeof params.userId === 'string' ? params.userId.trim() : '';
  const sessionId = typeof params.sessionId === 'string' ? params.sessionId.trim() : '';
  if (!userId || !sessionId) return state;

  const existingUserSessions = state.sessionsByUser[userId];
  if (!existingUserSessions || !existingUserSessions[sessionId]) return state;

  const now = params.now ?? Date.now();
  const nextUserSessions = { ...existingUserSessions };
  delete nextUserSessions[sessionId];

  const nextSessionsByUser = { ...state.sessionsByUser };
  const nextLastSeenByUser = { ...state.lastSeenByUser };

  if (Object.keys(nextUserSessions).length === 0) {
    delete nextSessionsByUser[userId];
    nextLastSeenByUser[userId] = now;
  } else {
    nextSessionsByUser[userId] = nextUserSessions;
  }

  return {
    sessionsByUser: nextSessionsByUser,
    lastSeenByUser: nextLastSeenByUser,
  };
}

/**
 * Remove all sessions for a user (e.g., explicit sign-out or session expiration).
 */
export function clearAllSessionsForUser(
  state: PresenceStoreState,
  userId?: string | null,
  now = Date.now(),
): PresenceStoreState {
  const uid = typeof userId === 'string' ? userId.trim() : '';
  if (!uid || !state.sessionsByUser[uid]) return state;

  const nextSessionsByUser = { ...state.sessionsByUser };
  delete nextSessionsByUser[uid];
  return {
    sessionsByUser: nextSessionsByUser,
    lastSeenByUser: {
      ...state.lastSeenByUser,
      [uid]: now,
    },
  };
}

/**
 * Expire stale sessions whose heartbeat is older than ttlMs.
 */
export function pruneExpiredPresenceSessions(
  state: PresenceStoreState,
  now = Date.now(),
  ttlMs = PRESENCE_EXPIRY_TTL_MS,
): PresenceStoreState {
  let changed = false;
  const nextSessionsByUser: Record<string, Record<string, PresenceSession>> = {};
  const nextLastSeenByUser: Record<string, number> = { ...state.lastSeenByUser };

  for (const [uid, sessions] of Object.entries(state.sessionsByUser)) {
    const kept: Record<string, PresenceSession> = {};
    let keptCount = 0;
    let latestHeartbeat = 0;

    for (const [sid, session] of Object.entries(sessions)) {
      if (session.lastHeartbeatAt > latestHeartbeat) {
        latestHeartbeat = session.lastHeartbeatAt;
      }
      if (now - session.lastHeartbeatAt <= ttlMs) {
        kept[sid] = session;
        keptCount += 1;
      } else {
        changed = true;
      }
    }

    if (keptCount > 0) {
      nextSessionsByUser[uid] = kept;
    } else if (Object.keys(sessions).length > 0) {
      changed = true;
      nextLastSeenByUser[uid] = latestHeartbeat || now;
    }
  }

  return changed
    ? { sessionsByUser: nextSessionsByUser, lastSeenByUser: nextLastSeenByUser }
    : state;
}

/**
 * Authoritative online check: returns true ONLY when the user has >= 1 non-expired active session.
 */
export function isUserOnline(
  state: PresenceStoreState,
  userId?: string | null,
  now = Date.now(),
  ttlMs = PRESENCE_EXPIRY_TTL_MS,
): boolean {
  const uid = typeof userId === 'string' ? userId.trim() : '';
  if (!uid) return false;
  const sessions = state.sessionsByUser[uid];
  if (!sessions) return false;
  return Object.values(sessions).some((s) => now - s.lastHeartbeatAt <= ttlMs);
}

export function getOnlineUserIds(
  state: PresenceStoreState,
  now = Date.now(),
  ttlMs = PRESENCE_EXPIRY_TTL_MS,
): Set<string> {
  const result = new Set<string>();
  for (const [uid, sessions] of Object.entries(state.sessionsByUser)) {
    if (Object.values(sessions).some((s) => now - s.lastHeartbeatAt <= ttlMs)) {
      result.add(uid);
    }
  }
  return result;
}

export function formatLastSeenLabel(params: {
  isOnline: boolean;
  lastSeenAt?: number | null;
  now?: number;
  hideLastSeen?: boolean;
  isBlocked?: boolean;
}): string | null {
  if (params.isBlocked) return null;
  if (params.isOnline) return 'Online';
  if (params.hideLastSeen) return null;
  const lastSeenAt = params.lastSeenAt;
  if (typeof lastSeenAt !== 'number' || !Number.isFinite(lastSeenAt) || lastSeenAt <= 0) {
    return null;
  }
  const now = params.now ?? Date.now();
  const diffMs = Math.max(0, now - lastSeenAt);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Last seen just now';
  if (mins < 60) return `Last seen ${mins} ${mins === 1 ? 'minute' : 'minutes'} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Last seen ${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = Math.floor(hours / 24);
  return `Last seen ${days} ${days === 1 ? 'day' : 'days'} ago`;
}
