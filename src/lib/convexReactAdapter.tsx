import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  CURRENT_USER_PROFILE_UPDATED_EVENT,
  invokeSupabaseFunction,
  notifyCurrentUserProfileUpdated,
} from './supabase';
import { notifySocialDataUpdated, SOCIAL_DATA_UPDATED_EVENT } from '../hooks/useSocialBackendMutation';
import { notifyWalletDataUpdated, WALLET_DATA_UPDATED_EVENT } from '../hooks/useWalletBackend';

export type SupabaseEdgeFunctionName = 'app-user' | 'app-social' | 'app-search' | 'app-wallet';

const FUNCTION_NAME_SYMBOL = Symbol.for('functionName');

function resolveSupabaseTarget(ref: any): { functionName: SupabaseEdgeFunctionName; operation: string } {
  let fullName = '';
  try {
    if (ref && typeof ref === 'object' && typeof ref[FUNCTION_NAME_SYMBOL] === 'string') {
      fullName = ref[FUNCTION_NAME_SYMBOL];
    } else if (ref && typeof ref === 'object' && typeof ref._name === 'string') {
      fullName = ref._name;
    } else {
      fullName = String(ref ?? '');
    }
  } catch {
    fullName = String(ref ?? '');
  }
  const [moduleName = 'social', operation = 'unknown'] = fullName.split(':');

  if (
    moduleName === 'users' ||
    moduleName === 'auth' ||
    moduleName === 'playsole' ||
    moduleName === 'push' ||
    moduleName === 'pushActions' ||
    moduleName === 'userSessions'
  ) {
    return { functionName: 'app-user', operation };
  }

  if (moduleName === 'search') {
    return { functionName: 'app-search', operation };
  }

  if (
    moduleName === 'wallet' ||
    moduleName === 'payments' ||
    moduleName === 'bachs' ||
    moduleName === 'clubkonnect' ||
    moduleName === 'cryptoWallets' ||
    moduleName === 'subscriptions' ||
    moduleName === 'ads' ||
    moduleName === 'adActions' ||
    moduleName === 'gifts' ||
    moduleName === 'rewards' ||
    moduleName === 'egg'
  ) {
    return { functionName: 'app-wallet', operation };
  }

  return { functionName: 'app-social', operation };
}

function notifyTargetUpdated(functionName: SupabaseEdgeFunctionName) {
  if (functionName === 'app-user') {
    notifyCurrentUserProfileUpdated();
  } else if (functionName === 'app-wallet') {
    notifyWalletDataUpdated();
  } else {
    notifySocialDataUpdated();
  }
}

export function useQuery<T = any>(
  queryReference: any,
  args: Record<string, unknown> | 'skip' = {},
): T | undefined {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const skip = args === 'skip';
  const { functionName, operation } = resolveSupabaseTarget(queryReference);
  const payloadKey = JSON.stringify(skip ? null : args ?? {});
  const requestKey = `${user?.uid ?? ''}:${functionName}:${operation}:${payloadKey}`;

  const [state, setState] = useState<{ key: string; data: T | undefined }>({
    key: '',
    data: undefined,
  });

  useEffect(() => {
    if (skip || authLoading) {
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
    const onRefresh = () => {
      void load();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener(SOCIAL_DATA_UPDATED_EVENT, onRefresh);
      window.addEventListener(CURRENT_USER_PROFILE_UPDATED_EVENT, onRefresh);
      window.addEventListener(WALLET_DATA_UPDATED_EVENT, onRefresh);
    }

    return () => {
      active = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener(SOCIAL_DATA_UPDATED_EVENT, onRefresh);
        window.removeEventListener(CURRENT_USER_PROFILE_UPDATED_EVENT, onRefresh);
        window.removeEventListener(WALLET_DATA_UPDATED_EVENT, onRefresh);
      }
    };
  }, [skip, authLoading, isAuthenticated, user?.uid, functionName, operation, payloadKey, requestKey]);

  if (skip) return undefined;
  return state.key === requestKey ? state.data : undefined;
}

export function usePaginatedQuery<T = any>(
  queryReference: any,
  args: Record<string, unknown> | 'skip' = {},
  options: { initialNumItems?: number } = {},
): {
  results: T[];
  status: 'LoadingFirstPage' | 'CanLoadMore' | 'LoadingMore' | 'Exhausted';
  loadMore: (numItems: number) => void;
  isLoading: boolean;
} {
  const data = useQuery<any>(
    queryReference,
    args === 'skip'
      ? 'skip'
      : { ...args, paginationOpts: { numItems: options.initialNumItems ?? 25, cursor: null } },
  );
  const results = Array.isArray(data) ? data : Array.isArray(data?.page) ? data.page : [];
  const isLoading = args !== 'skip' && data === undefined;
  return {
    results,
    status: isLoading ? 'LoadingFirstPage' : 'Exhausted',
    loadMore: () => {},
    isLoading,
  };
}

export function useMutation<T = any>(mutationReference: any) {
  const { functionName, operation } = resolveSupabaseTarget(mutationReference);
  return useCallback(
    async (args: Record<string, unknown> = {}): Promise<T> => {
      const result = await invokeSupabaseFunction<T>(functionName, {
        operation,
        payload: args ?? {},
      });
      notifyTargetUpdated(functionName);
      return result;
    },
    [functionName, operation],
  );
}

export function useAction<T = any>(actionReference: any) {
  const { functionName, operation } = resolveSupabaseTarget(actionReference);
  return useCallback(
    async (args: Record<string, unknown> = {}): Promise<T> => {
      const result = await invokeSupabaseFunction<T>(functionName, {
        operation,
        payload: args ?? {},
      });
      notifyTargetUpdated(functionName);
      return result;
    },
    [functionName, operation],
  );
}

export function useConvex() {
  return {
    query: async <T = any>(queryReference: any, args: Record<string, unknown> = {}): Promise<T> => {
      const { functionName, operation } = resolveSupabaseTarget(queryReference);
      return invokeSupabaseFunction<T>(functionName, { operation, payload: args ?? {} });
    },
    mutation: async <T = any>(mutationReference: any, args: Record<string, unknown> = {}): Promise<T> => {
      const { functionName, operation } = resolveSupabaseTarget(mutationReference);
      const result = await invokeSupabaseFunction<T>(functionName, { operation, payload: args ?? {} });
      notifyTargetUpdated(functionName);
      return result;
    },
    action: async <T = any>(actionReference: any, args: Record<string, unknown> = {}): Promise<T> => {
      const { functionName, operation } = resolveSupabaseTarget(actionReference);
      const result = await invokeSupabaseFunction<T>(functionName, { operation, payload: args ?? {} });
      notifyTargetUpdated(functionName);
      return result;
    },
  };
}

export class ConvexReactClient {
  constructor(_url: string) {}
  watchQuery() {
    return {
      localQueryResult: () => undefined,
      onUpdate: () => () => {},
    };
  }
  async query<T = any>(_queryReference: any, _args?: any): Promise<T> {
    throw new Error('Convex client is disabled; use Supabase backend.');
  }
  async mutation<T = any>(_mutationReference: any, _args?: any): Promise<T> {
    throw new Error('Convex client is disabled; use Supabase backend.');
  }
  async action<T = any>(_actionReference: any, _args?: any): Promise<T> {
    throw new Error('Convex client is disabled; use Supabase backend.');
  }
}

export const ConvexProvider: React.FC<{ client?: any; children: React.ReactNode }> = ({ children }) => <>{children}</>;
export const ConvexProviderWithAuth: React.FC<{ client?: any; useAuth?: any; children: React.ReactNode }> = ({ children }) => <>{children}</>;

export const Authenticated: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading || !isAuthenticated) return null;
  return <>{children}</>;
};

export const Unauthenticated: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading || isAuthenticated) return null;
  return <>{children}</>;
};

export const AuthLoading: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isLoading } = useAuth();
  if (!isLoading) return null;
  return <>{children}</>;
};
