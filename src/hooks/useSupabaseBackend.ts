import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  CURRENT_USER_PROFILE_UPDATED_EVENT,
  invokeSupabaseFunction,
  isSupabaseDataBackendEnabled,
  notifyCurrentUserProfileUpdated,
} from '../lib/supabase';
import {
  useOptionalConvexAction,
  useOptionalConvexMutation,
  useOptionalConvexQuery,
} from '../context/OptionalConvexClientContext';
import { notifySocialDataUpdated, SOCIAL_DATA_UPDATED_EVENT } from './useSocialBackendMutation';
import { notifyWalletDataUpdated, WALLET_DATA_UPDATED_EVENT } from './useWalletBackend';

export type BackendFunctionName = 'app-user' | 'app-social' | 'app-search' | 'app-wallet';

export interface BackendQueryOptions<T> {
  refreshIntervalMs?: number;
  unauthenticatedFallback?: T;
  backendEnabled?: boolean;
}

export interface BackendQueryState<T> {
  data: T | undefined;
  error: (Error & { status?: number }) | null;
  status: number | null;
  isLoading: boolean;
}

/**
 * Sibling read hook that exposes HTTP status and error state for callers that
 * need to distinguish HTTP 501 (unavailable feature) from ordinary failures.
 * Does not alter useBackendQuery behavior for existing consumers.
 */
export function useBackendQueryWithStatus<T = any>(
  convexQueryRef: any,
  functionName: BackendFunctionName,
  operation: string,
  args: Record<string, unknown> | 'skip' = {},
  options: BackendQueryOptions<T> = {},
): BackendQueryState<T> {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const backendEnabled = options.backendEnabled ?? isSupabaseDataBackendEnabled();
  const skip = args === 'skip';
  const payloadKey = JSON.stringify(skip ? null : args ?? {});
  const requestKey = `${user?.uid ?? ''}:${functionName}:${operation}:${payloadKey}`;

  const convexData = useOptionalConvexQuery<T>(
    convexQueryRef,
    backendEnabled || skip ? 'skip' : args,
  );

  const [state, setState] = useState<{
    key: string;
    data: T | undefined;
    error: (Error & { status?: number }) | null;
    status: number | null;
    isLoading: boolean;
  }>({
    key: '',
    data: undefined,
    error: null,
    status: null,
    isLoading: !skip,
  });

  useEffect(() => {
    if (!backendEnabled || skip || authLoading || !isAuthenticated) {
      setState({ key: requestKey, data: undefined, error: null, status: null, isLoading: authLoading });
      return;
    }

    let active = true;
    const payload = JSON.parse(payloadKey) as Record<string, unknown> | null;
    setState((prev) => ({ ...prev, key: requestKey, isLoading: true }));

    void (async () => {
      try {
        const data = await invokeSupabaseFunction<T>(functionName, {
          operation,
          payload: payload ?? {},
        });
        if (active) setState({ key: requestKey, data, error: null, status: 200, isLoading: false });
      } catch (err) {
        const typedErr: Error & { status?: number } =
          err instanceof Error ? (err as Error & { status?: number }) : new Error('Request failed.');
        const status = typeof typedErr.status === 'number' ? typedErr.status : null;
        if (active) setState({ key: requestKey, data: undefined, error: typedErr, status, isLoading: false });
      }
    })();

    return () => {
      active = false;
    };
  }, [backendEnabled, skip, authLoading, isAuthenticated, user?.uid, functionName, operation, payloadKey, requestKey]);

  if (skip) return { data: undefined, error: null, status: null, isLoading: false };
  if (!backendEnabled) return { data: convexData, error: null, status: null, isLoading: convexData === undefined };
  if (!isAuthenticated) return { data: options.unauthenticatedFallback, error: null, status: null, isLoading: authLoading };
  if (state.key !== requestKey) return { data: undefined, error: null, status: null, isLoading: true };
  return { data: state.data, error: state.error, status: state.status, isLoading: state.isLoading };
}

/**
 * Unified Supabase-first read hook that falls back to OptionalConvexClient only when
 * Supabase data backend is disabled. Never requires <ConvexProviderWithAuth> on root.
 */
export function useBackendQuery<T = any>(
  convexQueryRef: any,
  functionName: BackendFunctionName,
  operation: string,
  args: Record<string, unknown> | 'skip' = {},
  options: BackendQueryOptions<T> = {},
): T | undefined {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const backendEnabled = options.backendEnabled ?? isSupabaseDataBackendEnabled();
  const refreshIntervalMs = options.refreshIntervalMs ?? 0;
  const skip = args === 'skip';
  const payloadKey = JSON.stringify(skip ? null : args ?? {});
  const requestKey = `${user?.uid ?? ''}:${functionName}:${operation}:${payloadKey}`;

  const convexData = useOptionalConvexQuery<T>(
    convexQueryRef,
    backendEnabled || skip ? 'skip' : args,
  );

  const [state, setState] = useState<{ key: string; data: T | undefined }>({
    key: '',
    data: undefined,
  });

  useEffect(() => {
    if (!backendEnabled || skip || authLoading || !isAuthenticated) {
      setState({ key: requestKey, data: undefined });
      return;
    }

    let active = true;
    let pending = false;
    const payload = JSON.parse(payloadKey) as Record<string, unknown> | null;

    const load = async () => {
      if (pending) return;
      pending = true;
      try {
        const data = await invokeSupabaseFunction<T>(functionName, {
          operation,
          payload: payload ?? {},
        });
        if (active) setState({ key: requestKey, data });
      } catch {
        if (active) {
          setState((prev) => (prev.key === requestKey ? prev : { key: requestKey, data: undefined }));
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
      window.addEventListener(CURRENT_USER_PROFILE_UPDATED_EVENT, onRefresh);
      window.addEventListener(WALLET_DATA_UPDATED_EVENT, onRefresh);
    }

    return () => {
      active = false;
      if (interval !== null) clearInterval(interval);
      if (typeof window !== 'undefined') {
        window.removeEventListener(SOCIAL_DATA_UPDATED_EVENT, onRefresh);
        window.removeEventListener(CURRENT_USER_PROFILE_UPDATED_EVENT, onRefresh);
        window.removeEventListener(WALLET_DATA_UPDATED_EVENT, onRefresh);
      }
    };
  }, [backendEnabled, skip, authLoading, isAuthenticated, user?.uid, functionName, operation, payloadKey, requestKey, refreshIntervalMs]);

  if (!backendEnabled) return skip ? undefined : convexData;
  if (skip) return undefined;
  if (authLoading) return undefined;
  if (!isAuthenticated) return options.unauthenticatedFallback;
  return state.key === requestKey ? state.data : undefined;
}

export interface BackendMutationOptions {
  backendEnabled?: boolean;
  invalidateUser?: boolean;
  invalidateSocial?: boolean;
  invalidateWallet?: boolean;
  allowUnauthenticated?: boolean;
}

/**
 * Unified Supabase-first mutation hook that falls back to OptionalConvexClient only when
 * Supabase data backend is disabled.
 */
export function useBackendMutation<TArgs extends Record<string, unknown> = Record<string, unknown>, TResult = any>(
  convexMutationRef: any,
  functionName: BackendFunctionName,
  operation: string,
  options: BackendMutationOptions = {},
) {
  const { isAuthenticated } = useAuth();
  const backendEnabled = options.backendEnabled ?? isSupabaseDataBackendEnabled();
  const convexMutation = useOptionalConvexMutation(convexMutationRef);

  return useCallback(async (args: TArgs = {} as TArgs): Promise<TResult> => {
    if (!backendEnabled) {
      if (!convexMutation) throw new Error('This operation requires the Convex backend.');
      return convexMutation(args) as Promise<TResult>;
    }
    if (!isAuthenticated && !options.allowUnauthenticated) {
      throw new Error('Please sign in to continue.');
    }
    const result = await invokeSupabaseFunction<TResult>(functionName, {
      operation,
      payload: args ?? {},
    });
    if (options.invalidateUser || functionName === 'app-user') notifyCurrentUserProfileUpdated();
    if (options.invalidateSocial ?? (functionName === 'app-social' || functionName === 'app-search')) {
      notifySocialDataUpdated();
    }
    if (options.invalidateWallet || functionName === 'app-wallet') notifyWalletDataUpdated();
    return result;
  }, [
    backendEnabled,
    convexMutation,
    functionName,
    isAuthenticated,
    operation,
    options.allowUnauthenticated,
    options.invalidateSocial,
    options.invalidateUser,
    options.invalidateWallet,
  ]);
}

/**
 * Unified Supabase-first action hook that routes through Edge Functions when Supabase is enabled,
 * falling back to OptionalConvexClient only when Supabase is disabled.
 */
export function useBackendAction<TArgs extends Record<string, unknown> = Record<string, unknown>, TResult = any>(
  convexActionRef: any,
  functionName: BackendFunctionName,
  operation: string,
  options: BackendMutationOptions = {},
) {
  const { isAuthenticated } = useAuth();
  const backendEnabled = options.backendEnabled ?? isSupabaseDataBackendEnabled();
  const convexAction = useOptionalConvexAction(convexActionRef);

  return useCallback(async (args: TArgs = {} as TArgs): Promise<TResult> => {
    if (!backendEnabled) {
      if (!convexAction) throw new Error('This operation requires the Convex backend.');
      return convexAction(args) as Promise<TResult>;
    }
    if (!isAuthenticated && !options.allowUnauthenticated) {
      throw new Error('Please sign in to continue.');
    }
    const result = await invokeSupabaseFunction<TResult>(functionName, {
      operation,
      payload: args ?? {},
    });
    if (options.invalidateUser) notifyCurrentUserProfileUpdated();
    if (options.invalidateSocial) notifySocialDataUpdated();
    if (options.invalidateWallet || functionName === 'app-wallet') notifyWalletDataUpdated();
    return result;
  }, [
    backendEnabled,
    convexAction,
    functionName,
    isAuthenticated,
    operation,
    options.allowUnauthenticated,
    options.invalidateSocial,
    options.invalidateUser,
    options.invalidateWallet,
  ]);
}
