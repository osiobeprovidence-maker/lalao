import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { invokeSupabaseFunction, isSupabaseDataBackendEnabled } from '../lib/supabase';
import { useOptionalConvexQuery } from '../context/OptionalConvexClientContext';
import { SOCIAL_DATA_UPDATED_EVENT } from './useSocialBackendMutation';

type QueryState<T> = { key: string; data: T | undefined; error: Error | null };

const PUBLIC_SOCIAL_OPERATIONS = new Set([
  'listFeedPosts',
  'listPlatformTopics',
  'listActiveTopics',
  'listDiscoverableGroups',
]);

/** Route supported social reads through Supabase when configured (including whitelisted public reads when signed out). */
export function useSocialBackendQuery<T>(
  queryReference: any,
  operation: string,
  args: Record<string, unknown> | 'skip' = {},
  refreshIntervalMs = 0,
  backendEnabled = isSupabaseDataBackendEnabled(),
): { data: T | undefined; error: Error | null } {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const isPublicOp = PUBLIC_SOCIAL_OPERATIONS.has(operation);
  const canQuery = isAuthenticated || isPublicOp;
  const useSupabase = backendEnabled && canQuery;
  const payloadKey = JSON.stringify(args === 'skip' ? null : args);
  const requestKey = `${user?.uid ?? 'anon'}:${operation}:${payloadKey}`;
  const convexData = useOptionalConvexQuery<T>(
    queryReference,
    backendEnabled || useSupabase || args === 'skip' ? 'skip' : args,
  );
  const [state, setState] = useState<QueryState<T>>({
    key: '',
    data: undefined,
    error: null,
  });

  useEffect(() => {
    if (!useSupabase || args === 'skip' || authLoading || !canQuery) {
      setState({ key: requestKey, data: undefined, error: null });
      return;
    }

    let active = true;
    let pending = false;
    let loaded = false;
    const payload = JSON.parse(payloadKey) as Record<string, unknown> | null;
    setState((prev) => (prev.key === requestKey ? prev : { key: requestKey, data: undefined, error: null }));
    const load = async () => {
      if (pending) return;
      pending = true;
      try {
        const data = await invokeSupabaseFunction<T>('app-social', {
          operation,
          payload: payload ?? {},
        });
        if (active) setState({ key: requestKey, data, error: null });
        loaded = true;
      } catch (error: unknown) {
        if (active) {
          const message = error instanceof Error ? error : new Error('Could not load social data.');
          setState((previous) => ({
            key: requestKey,
            data: loaded && previous.key === requestKey ? previous.data : undefined,
            error: message,
          }));
        }
      } finally {
        pending = false;
      }
    };
    void load();
    const interval = refreshIntervalMs > 0 ? setInterval(() => { void load(); }, refreshIntervalMs) : null;
    const onRefresh = () => { void load(); };
    if (typeof window !== 'undefined') {
      window.addEventListener(SOCIAL_DATA_UPDATED_EVENT, onRefresh);
    }

    return () => {
      active = false;
      if (interval !== null) clearInterval(interval);
      if (typeof window !== 'undefined') {
        window.removeEventListener(SOCIAL_DATA_UPDATED_EVENT, onRefresh);
      }
    };
  }, [useSupabase, args === 'skip', authLoading, canQuery, user?.uid, operation, payloadKey, requestKey, refreshIntervalMs]);

  if (!backendEnabled) return { data: args === 'skip' ? undefined : convexData, error: null };
  if (!useSupabase) return { data: undefined, error: null };
  return state.key === requestKey
    ? { data: state.data, error: state.error }
    : { data: undefined, error: null };
}
