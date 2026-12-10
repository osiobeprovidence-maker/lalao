import { useEffect, useRef } from 'react';
import { createLalaoSupabaseClient, isSupabaseConfigured, isSupabaseDataBackendEnabled } from '../lib/supabase';
import { notifySocialDataUpdated } from './useSocialBackendMutation';

/**
 * Subscribes to Supabase Realtime postgres_changes for the active Live Room
 * and triggers a debounced refresh of the room's existing useBackendQuery hooks.
 * Cleans up deterministically on unmount or room/conversation change.
 */
export function useLiveRoomRealtime(groupId: string | null, conversationId: string | null) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!groupId || !isSupabaseDataBackendEnabled() || !isSupabaseConfigured()) return;
    const viteEnv = ((import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env ?? {}) as Record<string, string | undefined>;
    if (!viteEnv.VITE_SUPABASE_URL || !viteEnv.VITE_SUPABASE_PUBLISHABLE_KEY) return;
    const client = createLalaoSupabaseClient(
      {
        url: viteEnv.VITE_SUPABASE_URL,
        publishableKey: viteEnv.VITE_SUPABASE_PUBLISHABLE_KEY,
      },
      async () => null,
    );
    if (!client || typeof client.channel !== 'function') return;

    const triggerRefresh = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        notifySocialDataUpdated();
      }, 120);
    };

    const channelName = `live-room:${groupId}:${conversationId ?? 'none'}`;
    let channel = client
      .channel(channelName)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'groupChats', filter: `_id=eq.${groupId}` }, triggerRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'groupMembers', filter: `groupId=eq.${groupId}` }, triggerRefresh);

    if (conversationId) {
      channel = channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages', filter: `conversationId=eq.${conversationId}` },
        triggerRefresh,
      );
    }

    channel.subscribe();

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (typeof client.removeChannel === 'function') {
        void client.removeChannel(channel);
      }
    };
  }, [groupId, conversationId]);
}
