import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  CURRENT_USER_PROFILE_UPDATED_EVENT,
  invokeSupabaseFunction,
  isSupabaseDataBackendEnabled,
} from '../lib/supabase';

export type CurrentUserQueryResult = {
  data: any | null | undefined;
  error: Error | null;
  retry: () => void;
};

const CurrentUserQueryContext = createContext<CurrentUserQueryResult | null>(null);

/** Current-user identity is always resolved through the Supabase app-user function. */
export const CurrentUserQueryProvider: React.FC<{
  children: React.ReactNode;
  supabaseConfigured?: boolean;
}> = ({ children, supabaseConfigured }) => {
  if (isSupabaseDataBackendEnabled(supabaseConfigured)) {
    return React.createElement(SupabaseCurrentUserProvider, null, children);
  }
  return React.createElement(CurrentUserQueryContext.Provider, { value: {
      data: undefined,
      error: new Error('Current-user data is unavailable because Supabase is not configured.'),
      retry: () => undefined,
    } }, children);
};

export function evaluateAdminRouteAccess(params: {
  isAuthLoading: boolean;
  isAuthenticated: boolean;
  rawUser: Record<string, any> | null | undefined;
  userError: Error | null;
}): 'loading' | 'allow' | 'deny' {
  const { isAuthLoading, isAuthenticated, rawUser, userError } = params;
  if (isAuthLoading) return 'loading';
  if (!isAuthenticated || userError) return 'deny';
  if (rawUser === undefined) return 'loading';
  const role = rawUser?.role ?? null;
  const isAdminAccount = role === 'super_admin' || role === 'admin' || role === 'editor';
  return isAdminAccount ? 'allow' : 'deny';
}

export function classifyCurrentUserQueryError(error: unknown): {
  data: null | undefined;
  error: Error | null;
  shouldClearSession: boolean;
} {
  const status = typeof (error as { status?: unknown } | null)?.status === 'number'
    ? (error as { status: number }).status
    : null;
  if (status === 401) {
    // HTTP 401 means the selected session was rejected by the backend (expired/invalid).
    // Reconcile the client session back to unauthenticated so guest mode works cleanly,
    // without fabricating a profile or mistaking a 401 for a valid profile-not-found state.
    return { data: null, error: null, shouldClearSession: true };
  }
  return {
    data: undefined,
    error: error instanceof Error ? error : new Error('Could not load your Lalao profile.'),
    shouldClearSession: false,
  };
}

function SupabaseCurrentUserProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated, isLoading: authLoading, fetchAccessToken, clearRejectedSession } = useAuth();
  const [state, setState] = useState<{ data: any | null | undefined; error: Error | null }>({ data: undefined, error: null });
  const [attempt, setAttempt] = useState(0);
  const lastClearedUidRef = React.useRef<string | null>(null);

  useEffect(() => {
    if (authLoading) {
      setState({ data: undefined, error: null });
      return;
    }
    if (!isAuthenticated) {
      lastClearedUidRef.current = null;
      setState({ data: null, error: null });
      return;
    }

    let active = true;
    const currentUid = user?.uid ?? '__unknown__';
    setState({ data: undefined, error: null });

    void (async () => {
      try {
        let token = await fetchAccessToken({ forceRefreshToken: false });
        if (!active) return;
        if (!token) {
          // Do not call app-user without a token (which would return 401 and falsely
          // sign out a valid user). Try one forced refresh first.
          token = await fetchAccessToken({ forceRefreshToken: true });
          if (!active) return;
        }
        if (!token) {
          // Transient token unavailability (e.g. offline/network hiccup) must NOT
          // destroy the persisted Firebase/Playsole session.
          setState({
            data: undefined,
            error: new Error('Could not verify your session right now. Please check your connection and retry.'),
          });
          return;
        }
        const data = await invokeSupabaseFunction<any | null>(
          'app-user',
          { operation: 'getCurrentUser' },
          { accessToken: token },
        );
        if (active) {
          lastClearedUidRef.current = null;
          setState({ data, error: null });
        }
      } catch (firstError: unknown) {
        if (!active) return;
        const firstClassified = classifyCurrentUserQueryError(firstError);
        if (firstClassified.shouldClearSession) {
          // Retry once with a forced token refresh before treating a session as rejected.
          try {
            const refreshedToken = await fetchAccessToken({ forceRefreshToken: true });
            if (!active) return;
            if (!refreshedToken) {
              // Network/refresh failure without a fresh token — keep the session intact
              // and let the user retry instead of logging them out.
              setState({
                data: undefined,
                error: new Error('Could not refresh your session right now. Please retry.'),
              });
              return;
            }
            const data = await invokeSupabaseFunction<any | null>(
              'app-user',
              { operation: 'getCurrentUser' },
              { accessToken: refreshedToken },
            );
            if (active) {
              lastClearedUidRef.current = null;
              setState({ data, error: null });
            }
            return;
          } catch (retryError: unknown) {
            if (!active) return;
            const retryClassified = classifyCurrentUserQueryError(retryError);
            setState({ data: retryClassified.data, error: retryClassified.error });
            if (retryClassified.shouldClearSession && lastClearedUidRef.current !== currentUid) {
              lastClearedUidRef.current = currentUid;
              void clearRejectedSession();
            }
            return;
          }
        }
        setState({ data: firstClassified.data, error: firstClassified.error });
      }
    })();
    return () => { active = false; };
  }, [isAuthenticated, authLoading, user?.uid, attempt, fetchAccessToken, clearRejectedSession]);

  useEffect(() => {
    const refreshProfile = () => setAttempt((value) => value + 1);
    window.addEventListener(CURRENT_USER_PROFILE_UPDATED_EVENT, refreshProfile);
    return () => window.removeEventListener(CURRENT_USER_PROFILE_UPDATED_EVENT, refreshProfile);
  }, []);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return React.createElement(CurrentUserQueryContext.Provider, { value: { ...state, retry } }, children);
}

export function useCurrentUserQuery(): CurrentUserQueryResult {
  const result = useContext(CurrentUserQueryContext);
  if (!result) throw new Error('useCurrentUserQuery must be used within CurrentUserQueryProvider.');
  return result;
}
