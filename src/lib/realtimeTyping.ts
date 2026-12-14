import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabaseRealtimeClient } from './supabase';
import {
  applyTypingEvent,
  formatTypingStatusText,
  getTypingUsersForConversation,
  pruneExpiredTypingUsers,
  TYPING_BROADCAST_THROTTLE_MS,
  TYPING_STALE_EXPIRY_MS,
  TYPING_STOP_DEBOUNCE_MS,
  type TypingBroadcastEvent,
  type TypingParticipant,
  type TypingStateMap,
} from '../utils/typingIndicators';

const TYPING_EVENT_NAME = 'typing';

export function getTypingChannelName(conversationId: string): string {
  return `lalao:typing:${conversationId}`;
}

interface ChannelEntry {
  channel: RealtimeChannel;
  refCount: number;
  subscribed: boolean;
  pendingPayload: TypingBroadcastEvent | null;
}

/**
 * Shared singleton ref-counted Realtime typing store.
 * Guarantees MessagesView (conversation list) and ChatModal (header + typing bubble)
 * share ONE Supabase Realtime Broadcast channel per conversationId without colliding
 * or tearing down each other's subscriptions.
 */
class TypingRealtimeStore {
  private state: TypingStateMap = {};
  private listeners = new Set<() => void>();
  private channels = new Map<string, ChannelEntry>();
  private activeUserId: string | null = null;
  private pruneTimer: number | null = null;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    this.ensurePruneTimer();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && this.pruneTimer !== null) {
        window.clearInterval(this.pruneTimer);
        this.pruneTimer = null;
      }
    };
  };

  getSnapshot = (): TypingStateMap => this.state;

  private emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private ensurePruneTimer() {
    if (typeof window === 'undefined' || this.pruneTimer !== null) return;
    this.pruneTimer = window.setInterval(() => {
      const pruned = pruneExpiredTypingUsers(this.state, Date.now(), TYPING_STALE_EXPIRY_MS);
      if (pruned !== this.state) {
        this.state = pruned;
        this.emit();
      }
    }, 1000);
  }

  setCurrentUserId(userId: string | null) {
    this.activeUserId = userId;
  }

  acquireChannel(conversationId: string): () => void {
    const existing = this.channels.get(conversationId);
    if (existing) {
      existing.refCount += 1;
      return () => this.releaseChannel(conversationId);
    }

    const client = getSupabaseRealtimeClient();
    if (!client) return () => {};

    const channel = client.channel(getTypingChannelName(conversationId), {
      config: { broadcast: { self: false, ack: false } },
    });

    const entry: ChannelEntry = {
      channel,
      refCount: 1,
      subscribed: false,
      pendingPayload: null,
    };
    this.channels.set(conversationId, entry);

    channel
      .on('broadcast', { event: TYPING_EVENT_NAME }, ({ payload }) => {
        const evt = payload as TypingBroadcastEvent;
        if (!evt || evt.conversationId !== conversationId) return;
        const next = applyTypingEvent(this.state, evt, this.activeUserId, Date.now());
        if (next !== this.state) {
          this.state = next;
          this.emit();
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          entry.subscribed = true;
          if (entry.pendingPayload) {
            const toSend = entry.pendingPayload;
            entry.pendingPayload = null;
            void channel.send({
              type: 'broadcast',
              event: TYPING_EVENT_NAME,
              payload: toSend,
            });
          }
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          entry.subscribed = false;
        }
      });

    return () => this.releaseChannel(conversationId);
  }

  private releaseChannel(conversationId: string) {
    const entry = this.channels.get(conversationId);
    if (!entry) return;
    entry.refCount -= 1;
    if (entry.refCount > 0) return;

    this.channels.delete(conversationId);
    const client = getSupabaseRealtimeClient();
    if (client) {
      void client.removeChannel(entry.channel);
    }
    if (this.state[conversationId]) {
      const next = { ...this.state };
      delete next[conversationId];
      this.state = next;
      this.emit();
    }
  }

  sendTyping(payload: TypingBroadcastEvent) {
    const entry = this.channels.get(payload.conversationId);
    if (!entry) return;
    if (!entry.subscribed) {
      entry.pendingPayload = payload;
      return;
    }
    void entry.channel.send({
      type: 'broadcast',
      event: TYPING_EVENT_NAME,
      payload,
    });
  }
}

const typingStore = new TypingRealtimeStore();

export function useConversationTyping(params: {
  conversationId: string | null | undefined;
  currentUserId?: string | null;
  currentUserName?: string | null;
  currentUserAvatar?: string | null;
  enabled?: boolean;
}) {
  const {
    conversationId,
    currentUserId,
    currentUserName,
    currentUserAvatar,
    enabled = true,
  } = params;

  const typingState = useSyncExternalStore(typingStore.subscribe, typingStore.getSnapshot, typingStore.getSnapshot);
  const isLocallyTypingRef = useRef(false);
  const lastBroadcastAtRef = useRef(0);
  const stopTimerRef = useRef<number | null>(null);

  useEffect(() => {
    typingStore.setCurrentUserId(currentUserId ?? null);
  }, [currentUserId]);

  const broadcastTyping = useCallback(
    (isTyping: boolean) => {
      if (!conversationId || !currentUserId) return;
      typingStore.sendTyping({
        conversationId,
        userId: currentUserId,
        name: currentUserName || 'Someone',
        avatar: currentUserAvatar || undefined,
        isTyping,
        sentAt: Date.now(),
      });
    },
    [conversationId, currentUserId, currentUserName, currentUserAvatar],
  );

  const stopTyping = useCallback(() => {
    if (stopTimerRef.current !== null) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    if (isLocallyTypingRef.current) {
      isLocallyTypingRef.current = false;
      lastBroadcastAtRef.current = 0;
      broadcastTyping(false);
    }
  }, [broadcastTyping]);

  const notifyTyping = useCallback(() => {
    if (!enabled || !conversationId || !currentUserId) return;
    const now = Date.now();
    if (!isLocallyTypingRef.current || now - lastBroadcastAtRef.current >= TYPING_BROADCAST_THROTTLE_MS) {
      isLocallyTypingRef.current = true;
      lastBroadcastAtRef.current = now;
      broadcastTyping(true);
    }
    if (stopTimerRef.current !== null) {
      window.clearTimeout(stopTimerRef.current);
    }
    stopTimerRef.current = window.setTimeout(() => {
      stopTimerRef.current = null;
      if (isLocallyTypingRef.current) {
        isLocallyTypingRef.current = false;
        lastBroadcastAtRef.current = 0;
        broadcastTyping(false);
      }
    }, TYPING_STOP_DEBOUNCE_MS);
  }, [enabled, conversationId, currentUserId, broadcastTyping]);

  useEffect(() => {
    if (!enabled || !conversationId || !currentUserId) return;
    const release = typingStore.acquireChannel(conversationId);

    return () => {
      if (stopTimerRef.current !== null) {
        window.clearTimeout(stopTimerRef.current);
        stopTimerRef.current = null;
      }
      if (isLocallyTypingRef.current) {
        isLocallyTypingRef.current = false;
        typingStore.sendTyping({
          conversationId,
          userId: currentUserId,
          name: currentUserName || 'Someone',
          isTyping: false,
          sentAt: Date.now(),
        });
      }
      release();
    };
  }, [enabled, conversationId, currentUserId, currentUserName]);

  const typingUsers = useMemo<TypingParticipant[]>(
    () => getTypingUsersForConversation(typingState, conversationId, Date.now(), TYPING_STALE_EXPIRY_MS),
    [typingState, conversationId],
  );

  const typingText = useMemo(() => formatTypingStatusText(typingUsers), [typingUsers]);

  return {
    typingUsers,
    typingText,
    notifyTyping,
    stopTyping,
  };
}

export function useConversationListTyping(params: {
  conversationIds: string[];
  currentUserId?: string | null;
  enabled?: boolean;
}) {
  const { conversationIds, currentUserId, enabled = true } = params;
  const typingState = useSyncExternalStore(typingStore.subscribe, typingStore.getSnapshot, typingStore.getSnapshot);
  const idsKey = useMemo(
    () => [...new Set(conversationIds.filter(Boolean))].slice(0, 25).sort().join(','),
    [conversationIds],
  );

  useEffect(() => {
    typingStore.setCurrentUserId(currentUserId ?? null);
  }, [currentUserId]);

  useEffect(() => {
    if (!enabled || !currentUserId || !idsKey) return;
    const ids = idsKey.split(',').filter(Boolean);
    const releases = ids.map((convId) => typingStore.acquireChannel(convId));
    return () => {
      for (const release of releases) {
        release();
      }
    };
  }, [enabled, currentUserId, idsKey]);

  const getTypingPreview = useCallback(
    (conversationId: string): string | null => {
      const typers = getTypingUsersForConversation(typingState, conversationId, Date.now(), TYPING_STALE_EXPIRY_MS);
      return formatTypingStatusText(typers, { compact: true });
    },
    [typingState],
  );

  return { typingState, getTypingPreview };
}
