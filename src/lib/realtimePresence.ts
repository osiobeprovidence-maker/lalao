import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabaseRealtimeClient } from './supabase';
import {
  createEmptyPresenceState,
  formatLastSeenLabel,
  getOnlineUserIds,
  isUserOnline,
  PRESENCE_EXPIRY_TTL_MS,
  PRESENCE_HEARTBEAT_INTERVAL_MS,
  pruneExpiredPresenceSessions,
  registerPresenceSession,
  type PresenceStoreState,
} from '../utils/onlinePresence';

const GLOBAL_PRESENCE_CHANNEL = 'lalao:presence:global';

function generateSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

class GlobalPresenceStore {
  private state: PresenceStoreState = createEmptyPresenceState();
  private listeners = new Set<() => void>();
  private channel: RealtimeChannel | null = null;
  private refCount = 0;
  private pruneTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private sessionId: string = generateSessionId();
  private trackedUserId: string | null = null;
  private isSubscribed = false;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    this.acquire();
    return () => {
      this.listeners.delete(listener);
      this.release();
    };
  };

  getSnapshot = (): PresenceStoreState => this.state;

  private emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private syncFromChannel() {
    if (!this.channel) return;
    const raw = this.channel.presenceState<{ userId?: string; sessionId?: string; lastHeartbeatAt?: number }>();
    const now = Date.now();
    let next: PresenceStoreState = {
      sessionsByUser: {},
      lastSeenByUser: { ...this.state.lastSeenByUser },
    };

    for (const metas of Object.values(raw)) {
      for (const meta of metas) {
        if (meta?.userId && meta?.sessionId) {
          next = registerPresenceSession(next, {
            userId: meta.userId,
            sessionId: meta.sessionId,
            now: typeof meta.lastHeartbeatAt === 'number' ? meta.lastHeartbeatAt : now,
          });
        }
      }
    }

    // Record lastSeenAt for users who just transitioned from online -> offline
    for (const prevUid of Object.keys(this.state.sessionsByUser)) {
      if (!next.sessionsByUser[prevUid]) {
        next.lastSeenByUser[prevUid] = now;
      }
    }

    this.state = pruneExpiredPresenceSessions(next, now, PRESENCE_EXPIRY_TTL_MS);
    this.emit();
  }

  private acquire() {
    this.refCount += 1;
    if (this.refCount > 1) return;

    const client = getSupabaseRealtimeClient();
    if (!client) return;

    const channel = client.channel(GLOBAL_PRESENCE_CHANNEL, {
      config: { presence: { key: this.sessionId } },
    });
    this.channel = channel;

    channel
      .on('presence', { event: 'sync' }, () => this.syncFromChannel())
      .on('presence', { event: 'join' }, () => this.syncFromChannel())
      .on('presence', { event: 'leave' }, () => this.syncFromChannel())
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          this.isSubscribed = true;
          if (this.trackedUserId) {
            this.trackCurrentSession(this.trackedUserId);
          }
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          this.isSubscribed = false;
        }
      });

    if (typeof window !== 'undefined' && this.pruneTimer === null) {
      this.pruneTimer = window.setInterval(() => {
        const pruned = pruneExpiredPresenceSessions(this.state, Date.now(), PRESENCE_EXPIRY_TTL_MS);
        if (pruned !== this.state) {
          this.state = pruned;
          this.emit();
        }
      }, 15_000);
    }
  }

  private release() {
    this.refCount = Math.max(0, this.refCount - 1);
    if (this.refCount > 0) return;

    if (this.pruneTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.pruneTimer);
      this.pruneTimer = null;
    }
    this.stopHeartbeat();
    if (this.channel) {
      const client = getSupabaseRealtimeClient();
      if (client) void client.removeChannel(this.channel);
      this.channel = null;
      this.isSubscribed = false;
    }
  }

  private trackCurrentSession(userId: string) {
    if (!this.channel || !this.isSubscribed || !userId) return;
    void this.channel.track({
      userId,
      sessionId: this.sessionId,
      lastHeartbeatAt: Date.now(),
    });
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  startPublishing(userId: string) {
    const uid = userId.trim();
    if (!uid) return;
    this.trackedUserId = uid;
    this.acquire();
    if (this.isSubscribed) {
      this.trackCurrentSession(uid);
    }
    this.stopHeartbeat();
    if (typeof window !== 'undefined') {
      this.heartbeatTimer = window.setInterval(() => {
        if (this.trackedUserId && this.isSubscribed) {
          this.trackCurrentSession(this.trackedUserId);
        }
      }, PRESENCE_HEARTBEAT_INTERVAL_MS);
    }
  }

  stopPublishing() {
    this.stopHeartbeat();
    const prevUid = this.trackedUserId;
    this.trackedUserId = null;
    if (this.channel && this.isSubscribed && prevUid) {
      void this.channel.untrack();
    }
    if (prevUid) {
      this.release();
    }
  }
}

const presenceStore = new GlobalPresenceStore();

/**
 * Mount once for the authenticated user to publish session-level presence and
 * automatically untrack on sign-out, tab close, or session expiration.
 */
export function useGlobalPresencePublisher(params: {
  userId?: string | null;
  isAuthenticated: boolean;
}) {
  const { userId, isAuthenticated } = params;

  useEffect(() => {
    if (!isAuthenticated || !userId) {
      presenceStore.stopPublishing();
      return;
    }
    presenceStore.startPublishing(userId);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        presenceStore.startPublishing(userId);
      }
    };
    const handleOnline = () => presenceStore.startPublishing(userId);

    window.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    return () => {
      window.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      presenceStore.stopPublishing();
    };
  }, [userId, isAuthenticated]);
}

export function useOnlineUserIds(): Set<string> {
  const state = useSyncExternalStore(
    presenceStore.subscribe,
    presenceStore.getSnapshot,
    presenceStore.getSnapshot,
  );
  return useMemo(() => getOnlineUserIds(state, Date.now(), PRESENCE_EXPIRY_TTL_MS), [state]);
}

export function useUserOnlineStatus(
  userId?: string | null,
  options?: { hideLastSeen?: boolean; isBlocked?: boolean },
) {
  const state = useSyncExternalStore(
    presenceStore.subscribe,
    presenceStore.getSnapshot,
    presenceStore.getSnapshot,
  );
  return useMemo(() => {
    const online = isUserOnline(state, userId, Date.now(), PRESENCE_EXPIRY_TTL_MS);
    const lastSeenAt = userId ? state.lastSeenByUser[userId] ?? null : null;
    const statusLabel = formatLastSeenLabel({
      isOnline: online,
      lastSeenAt,
      hideLastSeen: options?.hideLastSeen,
      isBlocked: options?.isBlocked,
    });
    return { isOnline: online, lastSeenAt, statusLabel };
  }, [state, userId, options?.hideLastSeen, options?.isBlocked]);
}
