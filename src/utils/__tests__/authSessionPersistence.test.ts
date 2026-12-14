import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { classifyCurrentUserQueryError, evaluateAdminRouteAccess } from '../../hooks/useCurrentUserQuery';
import { applyPlaysoleRefreshResponse, refreshPlaysoleSession, type PlaysoleSession } from '../../lib/playsoleAuth';

const ROOT = path.resolve(import.meta.dirname, '../../..');

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.signature`;
}

test('1. Firebase initialization uses deterministic initializeAuth with local persistence (no async setPersistence race)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/lib/firebase.ts'), 'utf8');
  assert.ok(src.includes('initializeAuth('), 'firebase.ts must use initializeAuth');
  assert.ok(src.includes('indexedDBLocalPersistence'), 'firebase.ts must include indexedDBLocalPersistence');
  assert.ok(src.includes('browserLocalPersistence'), 'firebase.ts must include browserLocalPersistence');
  assert.ok(!src.includes('setPersistence(auth,'), 'firebase.ts must not call unawaited setPersistence(auth, ...)');
});

test('2. AuthContext subscribes via onIdTokenChanged, awaits authStateReady, and registers token provider synchronously', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/context/AuthContext.tsx'), 'utf8');
  assert.ok(src.includes('onIdTokenChanged(auth,'), 'AuthContext must listen with onIdTokenChanged');
  assert.ok(src.includes('auth.authStateReady()'), 'AuthContext must await authStateReady() before settling loading');
  assert.ok(src.includes('syncFirebaseUser'), 'AuthContext must expose syncFirebaseUser for immediate post-login state sync');
  assert.ok(
    src.indexOf('setSupabaseAccessTokenProvider((opts) =>') < src.indexOf('useEffect(() => {\r\n    setSupabaseAccessTokenProvider') ||
    src.indexOf('setSupabaseAccessTokenProvider((opts) =>') < src.indexOf('useEffect(() => {\n    setSupabaseAccessTokenProvider'),
    'Token provider must be registered synchronously before child useEffects run',
  );
});

test('3. useCurrentUserQuery never clears session on null/transient token failure and only clears on confirmed 401 after forced refresh', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/hooks/useCurrentUserQuery.ts'), 'utf8');
  assert.ok(
    src.includes('if (!token) {\n          // Transient token unavailability') ||
    src.includes('if (!token) {\r\n          // Transient token unavailability'),
    'useCurrentUserQuery must not invoke app-user without a token or clear session on transient null token',
  );
  assert.ok(
    src.includes('if (!refreshedToken) {'),
    'useCurrentUserQuery must keep session intact if forced refresh returns null',
  );

  // Unit check of error classifier
  const err401 = Object.assign(new Error('Unauthorized'), { status: 401 });
  assert.equal(classifyCurrentUserQueryError(err401).shouldClearSession, true);

  const err500 = Object.assign(new Error('Server error'), { status: 500 });
  assert.equal(classifyCurrentUserQueryError(err500).shouldClearSession, false);

  const errNetwork = new Error('Failed to fetch');
  assert.equal(classifyCurrentUserQueryError(errNetwork).shouldClearSession, false);
});

test('4. invokeSupabaseFunction retries once with forceRefresh=true on non-reset 401', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/lib/supabase.ts'), 'utf8');
  assert.ok(src.includes("code !== 'SESSION_RESET_REQUIRED'"), 'Must not retry when server explicitly demands SESSION_RESET_REQUIRED');
  assert.ok(src.includes('accessTokenProvider({ forceRefresh: true })'), 'Must force-refresh token on transient 401');
});

test('5. Protected route access waits for auth loading before denying', () => {
  assert.equal(
    evaluateAdminRouteAccess({
      isAuthLoading: true,
      isAuthenticated: false,
      rawUser: undefined,
      userError: null,
    }),
    'loading',
  );
  assert.equal(
    evaluateAdminRouteAccess({
      isAuthLoading: false,
      isAuthenticated: true,
      rawUser: undefined,
      userError: null,
    }),
    'loading',
  );
  assert.equal(
    evaluateAdminRouteAccess({
      isAuthLoading: false,
      isAuthenticated: false,
      rawUser: null,
      userError: null,
    }),
    'deny',
  );
});

test('6. Playsole session stays active while valid and refreshes cleanly near expiry', async () => {
  const now = 1_700_000_000_000;
  const freshExpSec = Math.floor(now / 1000) + 3600;
  const session: PlaysoleSession = {
    accessToken: 'acc_1',
    idToken: makeJwt({ iss: 'https://one.playsole.xyz', aud: 'lalao', sub: 'u_1', exp: freshExpSec }),
    refreshToken: 'ref_1',
    expiresAt: now + 30 * 60 * 1000,
    user: { sub: 'u_1', email: 'test@lalao.app' },
  };

  let refreshCalled = false;
  const unchanged = await refreshPlaysoleSession(session, async () => {
    refreshCalled = true;
    throw new Error('Should not refresh when >5m remain');
  }, now);
  assert.equal(refreshCalled, false);
  assert.equal(unchanged.idToken, session.idToken);

  const expiringSession: PlaysoleSession = { ...session, expiresAt: now + 60 * 1000 };
  const newExpSec = Math.floor(now / 1000) + 7200;
  const refreshed = await refreshPlaysoleSession(expiringSession, async () => ({
    access_token: 'acc_2',
    id_token: makeJwt({ iss: 'https://one.playsole.xyz', aud: 'lalao', sub: 'u_1', exp: newExpSec }),
    refresh_token: 'ref_2',
    expires_in: 7200,
  }), now);
  assert.equal(refreshed.accessToken, 'acc_2');
  assert.equal(refreshed.refreshToken, 'ref_2');

  const applied = applyPlaysoleRefreshResponse(expiringSession, {
    access_token: 'acc_3',
    id_token: makeJwt({ iss: 'https://one.playsole.xyz', aud: 'lalao', sub: 'u_1', exp: newExpSec }),
    expires_in: 7200,
  }, now);
  assert.equal(applied.accessToken, 'acc_3');
});
