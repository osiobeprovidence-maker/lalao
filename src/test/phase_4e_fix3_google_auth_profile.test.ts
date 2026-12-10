import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { classifyCurrentUserQueryError } from '../hooks/useCurrentUserQuery.ts';

test('Phase 4E-FIX3: AuthContext registers Supabase token provider once via ref (never clears to null on re-render)', () => {
  const authSrc = fs.readFileSync('src/context/AuthContext.tsx', 'utf8');
  assert.ok(authSrc.includes('fetchAccessTokenRef'), 'AuthContext must use fetchAccessTokenRef');
  assert.ok(
    authSrc.includes('setSupabaseAccessTokenProvider(() => fetchAccessTokenRef.current({ forceRefreshToken: false }))'),
    'Provider must read latest fetchAccessToken via ref',
  );
  assert.equal(
    authSrc.includes('}, [fetchAccessToken]);'),
    false,
    'Must not re-run setSupabaseAccessTokenProvider cleanup on every fetchAccessToken change',
  );
});

test('Phase 4E-FIX3: useCurrentUserQuery passes fresh token directly and retries once with forceRefreshToken before clearing session', () => {
  const querySrc = fs.readFileSync('src/hooks/useCurrentUserQuery.ts', 'utf8');
  assert.ok(querySrc.includes('fetchAccessToken({ forceRefreshToken: false })'), 'Must fetch token directly before getCurrentUser');
  assert.ok(querySrc.includes('fetchAccessToken({ forceRefreshToken: true })'), 'Must retry once with forced refresh before clearing session');
  assert.ok(querySrc.includes('token ? { accessToken: token } : undefined'), 'Must forward Bearer token directly to invokeSupabaseFunction');
});

test('Phase 4E-FIX3: Error classification still distinguishes HTTP 401 from network/500 errors', () => {
  const r401 = classifyCurrentUserQueryError(Object.assign(new Error('Unauthorized.'), { status: 401 }));
  assert.equal(r401.shouldClearSession, true);
  assert.equal(r401.data, null);

  const r500 = classifyCurrentUserQueryError(Object.assign(new Error('Server error'), { status: 500 }));
  assert.equal(r500.shouldClearSession, false);
  assert.equal(r500.data, undefined);
});
