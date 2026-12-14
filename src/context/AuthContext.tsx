import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { User, onIdTokenChanged, signOut } from 'firebase/auth';
import { auth } from '../lib/firebase';
import {
  getPlaysoleSession,
  refreshPlaysoleTokenIfNeeded,
  logoutPlaysole,
  PlaysoleSession,
} from '../lib/playsoleAuth';
import {
  invokeSupabaseFunction,
  isSupabaseNotificationsBackendEnabled,
  SESSION_RESET_REQUIRED_EVENT,
  setSupabaseAccessTokenProvider,
} from '../lib/supabase';
import { getTokenForSelectedIdentity } from '../lib/selectedIdentityToken';

export interface UnifiedAuthUser {
  uid: string;
  email?: string | null;
  displayName?: string | null;
  photoURL?: string | null;
  provider: 'firebase' | 'playsole';
  lastSignInProvider?: 'firebase' | 'playsole';
  getIdToken?: (forceRefresh?: boolean) => Promise<string | null>;
  [key: string]: any;
}

interface AuthContextType {
  user: ((User | UnifiedAuthUser) & { id?: string; role?: string; [key: string]: any }) | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isPlaysoleAuth: boolean;
  authError: string | null;
  fetchAccessToken: (args: { forceRefreshToken: boolean }) => Promise<string | null>;
  selectFirebaseIdentity: () => Promise<void>;
  syncFirebaseUser: (user: User | null) => void;
  clearRejectedSession: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  isLoading: true,
  isAuthenticated: false,
  isPlaysoleAuth: false,
  authError: null,
  fetchAccessToken: async () => null,
  selectFirebaseIdentity: async () => {},
  syncFirebaseUser: () => {},
  clearRejectedSession: async () => {},
  logout: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [playsoleSession, setPlaysoleSession] = useState<PlaysoleSession | null>(() => getPlaysoleSession());
  const [playsoleAuthError, setPlaysoleAuthError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Sync Playsole session state on local storage / custom events
  useEffect(() => {
    const handlePlaysoleChange = () => {
      const nextSession = getPlaysoleSession();
      setPlaysoleSession(nextSession);
      if (nextSession) setPlaysoleAuthError(null);
    };

    window.addEventListener('playsole_auth_changed', handlePlaysoleChange);
    window.addEventListener('storage', handlePlaysoleChange);

    return () => {
      window.removeEventListener('playsole_auth_changed', handlePlaysoleChange);
      window.removeEventListener('storage', handlePlaysoleChange);
    };
  }, []);

  // Listen to Firebase Auth + ID token state and await authStateReady() before
  // clearing isLoading so persisted sessions are never treated as signed-out during hydration.
  useEffect(() => {
    if (!auth) {
      setIsLoading(false);
      return undefined;
    }
    let active = true;
    const unsubscribe = onIdTokenChanged(auth, (currentUser) => {
      if (!active) return;
      setFirebaseUser(currentUser);
      setIsLoading(false);
    });

    if (typeof auth.authStateReady === 'function') {
      auth.authStateReady()
        .then(() => {
          if (!active) return;
          setFirebaseUser(auth.currentUser);
          setIsLoading(false);
        })
        .catch(() => {
          if (active) setIsLoading(false);
        });
    }

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Once Playsole is selected, refresh failure keeps that identity selected
  // until Playsole reauthentication or an explicit logout.
  const playsoleSelected = !!playsoleSession || !!playsoleAuthError;
  const unifiedUser: User | UnifiedAuthUser | null = playsoleSelected
    ? (playsoleSession && !playsoleAuthError ? {
        uid: playsoleSession.user.sub,
        email: playsoleSession.user.email ?? null,
        displayName: playsoleSession.user.name ?? null,
        photoURL: playsoleSession.user.picture ?? null,
        provider: 'playsole',
        lastSignInProvider: 'playsole',
        getIdToken: async () => {
          try {
            const token = await refreshPlaysoleTokenIfNeeded();
            if (!token) setPlaysoleAuthError('Your Playsole session expired or could not be refreshed. Sign in with Playsole again.');
            return token;
          } catch {
            setPlaysoleAuthError('Your Playsole session could not be refreshed. Sign in with Playsole again.');
            return null;
          }
        },
      } : null)
    : firebaseUser;

  const fetchAccessToken = useCallback(async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
    return getTokenForSelectedIdentity({
      playsoleSelected,
      getPlaysoleToken: async () => {
        if (playsoleAuthError) return null;
        try {
          const token = await refreshPlaysoleTokenIfNeeded();
          if (token) return token;
          setPlaysoleAuthError('Your Playsole session expired or could not be refreshed. Sign in with Playsole again.');
          return null;
        } catch {
          console.warn('Error fetching Playsole token. Reauthentication is required.');
          setPlaysoleAuthError('Your Playsole session could not be refreshed. Sign in with Playsole again.');
          return null;
        }
      },
      getFirebaseToken: async () => {
        if (!(firebaseUser ?? auth?.currentUser)) return null;
        try {
          const u = firebaseUser ?? auth?.currentUser;
          return await u!.getIdToken(forceRefreshToken);
        } catch (error) {
          console.warn('Error fetching Firebase token:', error);
          return null;
        }
      },
    });
  }, [playsoleSelected, playsoleAuthError, playsoleSession, firebaseUser]);

  const fetchAccessTokenRef = useRef(fetchAccessToken);
  fetchAccessTokenRef.current = fetchAccessToken;
  const sessionResetInFlightRef = useRef(false);

  // Register synchronously so child useEffects (which run before parent useEffects in React)
  // never observe a null token provider during initial hydration or StrictMode double-mount.
  setSupabaseAccessTokenProvider((opts) =>
    fetchAccessTokenRef.current({ forceRefreshToken: Boolean(opts?.forceRefresh) }),
  );

  useEffect(() => {
    setSupabaseAccessTokenProvider((opts) =>
      fetchAccessTokenRef.current({ forceRefreshToken: Boolean(opts?.forceRefresh) }),
    );
    return () => setSupabaseAccessTokenProvider(null);
  }, []);

  // Handle server-initiated global session resets (HTTP 401 SESSION_RESET_REQUIRED).
  // Clears persisted Firebase and Playsole sessions across desktop/mobile/PWA and
  // redirects once to /login without causing redirect or refresh loops.
  useEffect(() => {
    const handleSessionReset = async () => {
      if (sessionResetInFlightRef.current) return;
      sessionResetInFlightRef.current = true;
      try {
        try {
          await logoutPlaysole();
        } catch {
          // Best-effort Playsole cleanup.
        }
        setPlaysoleSession(null);
        setPlaysoleAuthError(null);

        if (auth?.currentUser) {
          try {
            await signOut(auth);
          } catch {
            // Best-effort Firebase sign-out.
          }
          setFirebaseUser(null);
        }

        try {
          sessionStorage.setItem('lalao_session_reset_notice', '1');
        } catch {
          // Ignore storage unavailability.
        }

        if (typeof window !== 'undefined') {
          const path = window.location.pathname;
          if (path !== '/login' && !path.startsWith('/auth/playsole/callback')) {
            window.location.replace('/login');
          }
        }
      } finally {
        window.setTimeout(() => {
          sessionResetInFlightRef.current = false;
        }, 1000);
      }
    };

    window.addEventListener(SESSION_RESET_REQUIRED_EVENT, handleSessionReset);
    return () => window.removeEventListener(SESSION_RESET_REQUIRED_EVENT, handleSessionReset);
  }, []);

  const selectFirebaseIdentity = useCallback(async () => {
    if (playsoleSession || playsoleAuthError) await logoutPlaysole();
    setPlaysoleSession(null);
    setPlaysoleAuthError(null);
  }, [playsoleSession, playsoleAuthError]);

  const syncFirebaseUser = useCallback((nextUser: User | null) => {
    setFirebaseUser(nextUser);
    setIsLoading(false);
  }, []);

  /**
   * Reconcile only the currently selected client session when the backend
   * definitively rejects it with HTTP 401 (stale/expired/invalid token).
   */
  const clearRejectedSession = useCallback(async () => {
    if (playsoleSelected) {
      try {
        await logoutPlaysole();
      } catch (e) {
        console.warn('[AuthContext] Failed to clear rejected Playsole session:', e);
      }
      setPlaysoleSession(null);
      setPlaysoleAuthError(null);
      return;
    }

    if (firebaseUser && auth) {
      try {
        await signOut(auth);
      } catch (e) {
        console.warn('[AuthContext] Failed to sign out rejected Firebase session:', e);
      }
      setFirebaseUser(null);
    }
  }, [playsoleSelected, firebaseUser]);

  const logout = useCallback(async () => {
    try {
      const { getCurrentWebPushSubscription } = await import('../lib/push');
      const sub = await getCurrentWebPushSubscription();
      if (sub && isSupabaseNotificationsBackendEnabled() && (firebaseUser || playsoleSession)) {
        await invokeSupabaseFunction<boolean>('app-social', {
          operation: 'deactivateWebPushSubscription',
          payload: { endpoint: sub.endpoint },
        });
      }
    } catch (e) {
      console.warn('[AuthContext] Failed to deactivate push subscription on logout:', e);
    }

    try {
      if (firebaseUser && auth) {
        await signOut(auth);
      }
    } catch (e) {
      console.warn('Firebase signout error:', e);
    }

    try {
      await logoutPlaysole();
      setPlaysoleSession(null);
      setPlaysoleAuthError(null);
    } catch (e) {
      console.warn('Playsole logout error:', e);
    }

    try {
      const { clearOneSignalUser } = await import('../lib/onesignal');
      await clearOneSignalUser();
    } catch (e) {
      console.warn('[AuthContext] OneSignal logout error:', e);
    }
  }, [firebaseUser, playsoleSession]);

  const contextValue = useMemo(() => ({
    user: unifiedUser,
    isLoading,
    isAuthenticated: !!unifiedUser,
    isPlaysoleAuth: playsoleSelected,
    authError: playsoleAuthError,
    fetchAccessToken,
    selectFirebaseIdentity,
    syncFirebaseUser,
    clearRejectedSession,
    logout,
  }), [unifiedUser, isLoading, playsoleSelected, playsoleAuthError, fetchAccessToken, selectFirebaseIdentity, syncFirebaseUser, clearRejectedSession, logout]);

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
