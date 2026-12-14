import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

  const [typingState, setTypingState] = useState<TypingStateMap>({});
  const channelRef = useRef<RealtimeChannel | null>(null);
  const isLocallyTypingRef = useRef(false);
  const lastBroadcastAtRef = useRef(0);
  const stopTimerRef = useRef<number | null>(null);

  const broadcastTyping = useCallback(
    (isTyping: boolean) => {
      const ch = channelRef.current;
      if (!ch || !conversationId || !currentUserId) return;
      const payload: TypingBroadcastEvent = {
        conversationId,
        userId: currentUserId,
        name: currentUserName || 'Someone',
        avatar: currentUserAvatar || undefined,
        isTyping,
        sentAt: Date.now(),
      };
      void ch.send({
        type: 'broadcast',
        event: TYPING_EVENT_NAME,
        payload,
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
    if (!enabled || !conversationId || !currentUserId) {
      setTypingState({});
      return;
    }
    const client = getSupabaseRealtimeClient();
    if (!client) return;

    const channel = client.channel(getTypingChannelName(conversationId), {
      config: { broadcast: { self: false } },
    });
    channelRef.current = channel;

    channel
      .on('broadcast', { event: TYPING_EVENT_NAME }, ({ payload }) => {
        const evt = payload as TypingBroadcastEvent;
        if (!evt || evt.conversationId !== conversationId) return;
        setTypingState((prev) => applyTypingEvent(prev, evt, currentUserId, Date.now()));
      })
      .subscribe();

    const pruneInterval = window.setInterval(() => {
      setTypingState((prev) => pruneExpiredTypingUsers(prev, Date.now(), TYPING_STALE_EXPIRY_MS));
    }, 1000);

    return () => {
      window.clearInterval(pruneInterval);
      if (stopTimerRef.current !== null) {
        window.clearTimeout(stopTimerRef.current);
        stopTimerRef.current = null;
      }
      if (isLocallyTypingRef.current) {
        isLocallyTypingRef.current = false;
        void channel.send({
          type: 'broadcast',
          event: TYPING_EVENT_NAME,
          payload: {
            conversationId,
            userId: currentUserId,
            name: currentUserName || 'Someone',
            isTyping: false,
            sentAt: Date.now(),
          },
        });
      }
      channelRef.current = null;
      void client.removeChannel(channel);
      setTypingState({});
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
  const [typingState, setTypingState] = useState<TypingStateMap>({});
  const idsKey = useMemo(
    () => [...new Set(conversationIds.filter(Boolean))].slice(0, 25).sort().join(','),
    [conversationIds],
  );

  useEffect(() => {
    if (!enabled || !currentUserId || !idsKey) {
      setTypingState({});
      return;
    }
    const client = getSupabaseRealtimeClient();
    if (!client) return;

    const ids = idsKey.split(',').filter(Boolean);
    const channels: RealtimeChannel[] = ids.map((convId) => {
      const ch = client.channel(getTypingChannelName(convId), {
        config: { broadcast: { self: false } },
      });
      ch.on('broadcast', { event: TYPING_EVENT_NAME }, ({ payload }) => {
        const evt = payload as TypingBroadcastEvent;
        if (!evt || evt.conversationId !== convId) return;
        setTypingState((prev) => applyTypingEvent(prev, evt, currentUserId, Date.now()));
      }).subscribe();
      return ch;
    });

    const pruneInterval = window.setInterval(() => {
      setTypingState((prev) => pruneExpiredTypingUsers(prev, Date.now(), TYPING_STALE_EXPIRY_MS));
    }, 1000);

    return () => {
      window.clearInterval(pruneInterval);
      for (const ch of channels) {
        void client.removeChannel(ch);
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
