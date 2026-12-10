import { useEffect, useState } from 'react';
import { api } from '../../convex/_generated/api';
import { useAuth } from '../context/AuthContext';
import {
  CURRENT_USER_PROFILE_UPDATED_EVENT,
  invokeSupabaseFunction,
  isSupabaseProfileReadsBackendEnabled,
} from '../lib/supabase';
import { useOptionalConvexQuery } from '../context/OptionalConvexClientContext';
import { SOCIAL_DATA_UPDATED_EVENT } from './useSocialBackendMutation';

type PublicUserProfileState = {
  data: Record<string, any> | null | undefined;
  error: Error | null;
};

/** Uses the authenticated public-profile Edge Function when enabled; otherwise preserves the Convex query path. */
export function useUserByUsernameQuery(username: string | undefined): PublicUserProfileState {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const backendEnabled = isSupabaseProfileReadsBackendEnabled();
  const useSupabase = backendEnabled && isAuthenticated;
  const convexProfile = useOptionalConvexQuery<Record<string, any> | null>(
    api.users.getUserByUsername,
    username && !backendEnabled && !authLoading ? { username } : 'skip',
  );
  const [supabaseState, setSupabaseState] = useState<PublicUserProfileState>({ data: undefined, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!useSupabase) {
      setSupabaseState({ data: undefined, error: null });
      return;
    }
    if (!username) {
      setSupabaseState({ data: null, error: null });
      return;
    }

    let active = true;
    setSupabaseState((prev) => (prev.data ? prev : { data: undefined, error: null }));
    invokeSupabaseFunction<Record<string, any> | null>('app-user', {
      operation: 'getUserByUsername',
      payload: { username },
    }).then((data) => {
      if (active) setSupabaseState({ data, error: null });
    }).catch((error: unknown) => {
      if (active) {
        setSupabaseState({
          data: undefined,
          error: error instanceof Error ? error : new Error('Could not load this public profile.'),
        });
      }
    });
    return () => { active = false; };
  }, [useSupabase, username, attempt]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const refresh = () => setAttempt((v) => v + 1);
    window.addEventListener(CURRENT_USER_PROFILE_UPDATED_EVENT, refresh);
    window.addEventListener(SOCIAL_DATA_UPDATED_EVENT, refresh);
    return () => {
      window.removeEventListener(CURRENT_USER_PROFILE_UPDATED_EVENT, refresh);
      window.removeEventListener(SOCIAL_DATA_UPDATED_EVENT, refresh);
    };
  }, []);

  if (backendEnabled && authLoading) return { data: undefined, error: null };
  if (backendEnabled && !isAuthenticated) return { data: null, error: null };
  if (useSupabase) return supabaseState;
  return { data: convexProfile, error: null };
}
