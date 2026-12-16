import { useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabaseRealtimeClient } from './supabase';

export type ChatActivityStatus = 'viewing' | 'away' | 'screenshot';

export interface PeerChatActivity {
  userId: string;
  userName: string;
  status: ChatActivityStatus;
  updatedAt: number;
}

const ACTIVITY_EVENT = 'chat_activity';
const WALLPAPER_EVENT = 'chat_wallpaper';
const ACTIVITY_HEARTBEAT_MS = 15_000;
const ACTIVITY_STALE_MS = 35_000;
const SCREENSHOT_DISPLAY_MS = 8_000;

export function getChatActivityChannelName(conversationId: string): string {
  return `lalao:activity:${conversationId}`;
}

export function formatPeerActivityText(params: {
  isTyping: boolean;
  typingText: string | null;
  peerActivity: PeerChatActivity | null;
  fallbackName?: string;
}): { text: string; kind: 'screenshot' | 'typing' | 'viewing' | 'away' } | null {
  const { isTyping, typingText, peerActivity, fallbackName } = params;
  const name = peerActivity?.userName || fallbackName || 'Someone';

  if (peerActivity?.status === 'screenshot') {
    return { text: `${name} took a screenshot`, kind: 'screenshot' };
  }
  if (isTyping && typingText) {
    return { text: typingText, kind: 'typing' };
  }
  if (peerActivity?.status === 'viewing') {
    return { text: `${name} is looking at the chat`, kind: 'viewing' };
  }
  if (peerActivity?.status === 'away') {
    return { text: `${name} is away`, kind: 'away' };
  }
  return null;
}

export function useConversationActivity(params: {
  conversationId: string | null | undefined;
  currentUserId: string | null | undefined;
  currentUserName: string | null | undefined;
  enabled?: boolean;
  onWallpaperChange?: (wallpaperUrl: string | null) => void;
}) {
  const { conversationId, currentUserId, currentUserName, enabled = true, onWallpaperChange } = params;
  const [peerActivity, setPeerActivity] = useState<PeerChatActivity | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const subscribedRef = useRef(false);
  const onWallpaperChangeRef = useRef(onWallpaperChange);
  onWallpaperChangeRef.current = onWallpaperChange;

  useEffect(() => {
    setPeerActivity(null);
    if (!enabled || !conversationId || !currentUserId || conversationId.startsWith('mock_')) {
      return;
    }

    const client = getSupabaseRealtimeClient();
    if (!client) return;

    const sendActivity = (status: ChatActivityStatus) => {
      if (!channelRef.current || !subscribedRef.current) return;
      void channelRef.current.send({
        type: 'broadcast',
        event: ACTIVITY_EVENT,
        payload: {
          conversationId,
          userId: currentUserId,
          userName: currentUserName || 'Someone',
          status,
          updatedAt: Date.now(),
        },
      });
    };

    const channel = client.channel(getChatActivityChannelName(conversationId), {
      config: { broadcast: { self: false, ack: false } },
    });
    channelRef.current = channel;

    let screenshotResetTimer: number | null = null;

    channel
      .on('broadcast', { event: ACTIVITY_EVENT }, ({ payload }) => {
        if (!payload || typeof payload !== 'object') return;
        const p = payload as Partial<PeerChatActivity & { conversationId?: string }>;
        if (p.conversationId !== conversationId) return;
        if (!p.userId || p.userId === currentUserId) return;
        if (p.status !== 'viewing' && p.status !== 'away' && p.status !== 'screenshot') return;

        const next: PeerChatActivity = {
          userId: p.userId,
          userName: p.userName || 'Someone',
          status: p.status,
          updatedAt: Date.now(),
        };
        setPeerActivity(next);

        if (screenshotResetTimer !== null) {
          window.clearTimeout(screenshotResetTimer);
          screenshotResetTimer = null;
        }
        if (p.status === 'screenshot') {
          screenshotResetTimer = window.setTimeout(() => {
            setPeerActivity((prev) =>
              prev && prev.userId === next.userId && prev.status === 'screenshot'
                ? { ...prev, status: 'viewing', updatedAt: Date.now() }
                : prev,
            );
          }, SCREENSHOT_DISPLAY_MS);
        }
      })
      .on('broadcast', { event: WALLPAPER_EVENT }, ({ payload }) => {
        if (!payload || typeof payload !== 'object') return;
        const p = payload as { conversationId?: string; wallpaperUrl?: string | null };
        if (p.conversationId !== conversationId) return;
        onWallpaperChangeRef.current?.(typeof p.wallpaperUrl === 'string' && p.wallpaperUrl ? p.wallpaperUrl : null);
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          subscribedRef.current = true;
          sendActivity(document.visibilityState === 'visible' ? 'viewing' : 'away');
        } else {
          subscribedRef.current = false;
        }
      });

    const handleVisibility = () => {
      sendActivity(document.visibilityState === 'visible' ? 'viewing' : 'away');
    };
    const handleFocus = () => sendActivity('viewing');
    const handleBlur = () => sendActivity('away');

    const handleKeyUp = (e: KeyboardEvent) => {
      const isPrintScreen = e.key === 'PrintScreen' || e.code === 'PrintScreen';
      const isMacScreenshot = e.metaKey && e.shiftKey && ['3', '4', '5'].includes(e.key);
      if (isPrintScreen || isMacScreenshot) {
        sendActivity('screenshot');
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('keyup', handleKeyUp);

    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === 'visible' && document.hasFocus()) {
        sendActivity('viewing');
      }
      setPeerActivity((prev) => {
        if (!prev) return null;
        if (prev.status === 'viewing' && Date.now() - prev.updatedAt > ACTIVITY_STALE_MS) {
          return { ...prev, status: 'away', updatedAt: Date.now() };
        }
        return prev;
      });
    }, ACTIVITY_HEARTBEAT_MS);

    return () => {
      sendActivity('away');
      if (screenshotResetTimer !== null) window.clearTimeout(screenshotResetTimer);
      window.clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('keyup', handleKeyUp);
      subscribedRef.current = false;
      channelRef.current = null;
      void client.removeChannel(channel);
    };
  }, [conversationId, currentUserId, currentUserName, enabled]);

  const broadcastWallpaperUpdate = (wallpaperUrl: string | null) => {
    if (!channelRef.current || !subscribedRef.current || !conversationId) return;
    void channelRef.current.send({
      type: 'broadcast',
      event: WALLPAPER_EVENT,
      payload: { conversationId, wallpaperUrl },
    });
  };

  return { peerActivity, broadcastWallpaperUpdate };
}
