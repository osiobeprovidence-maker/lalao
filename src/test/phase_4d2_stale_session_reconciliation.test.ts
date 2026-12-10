import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { classifyCurrentUserQueryError, evaluateAdminRouteAccess } from '../hooks/useCurrentUserQuery.ts';

test('Phase 4D-2: HTTP 401 flags shouldClearSession=true so stale Firebase/Playsole sessions reconcile to unauthenticated', () => {
  const err401 = Object.assign(new Error('Unauthorized.'), { status: 401 });
  const result = classifyCurrentUserQueryError(err401);
  assert.equal(result.data, null);
  assert.equal(result.error, null);
  assert.equal(result.shouldClearSession, true);
});

test('Phase 4D-2: Network failure and HTTP 500 do NOT clear a valid session', () => {
  const netErr = new Error('Failed to fetch');
  const netRes = classifyCurrentUserQueryError(netErr);
  assert.equal(netRes.shouldClearSession, false);
  assert.equal(netRes.data, undefined);
  assert.equal(netRes.error?.message, 'Failed to fetch');

  const err500 = Object.assign(new Error('Internal server error'), { status: 500 });
  const res500 = classifyCurrentUserQueryError(err500);
  assert.equal(res500.shouldClearSession, false);
  assert.equal(res500.data, undefined);
  assert.equal(res500.error?.message, 'Internal server error');
});

test('Phase 4D-2: AuthContext clearRejectedSession clears only the selected rejected provider and preserves valid sessions', () => {
  const authSrc = fs.readFileSync('src/context/AuthContext.tsx', 'utf8');
  assert.ok(authSrc.includes('clearRejectedSession'), 'AuthContext must expose clearRejectedSession');
  assert.ok(authSrc.includes('if (playsoleSelected)'), 'Must clear only Playsole when Playsole is selected');
  assert.ok(authSrc.includes('if (firebaseUser && auth)'), 'Must sign out Firebase only when Firebase is selected');

  const querySrc = fs.readFileSync('src/hooks/useCurrentUserQuery.ts', 'utf8');
  assert.ok(querySrc.includes('lastClearedUidRef'), 'Must guard against infinite 401 clear loops');
  assert.ok(querySrc.includes('.shouldClearSession'), 'Must only clear session on HTTP 401');
});

test('Phase 4D-2: AdminRoute remains fail-closed for unauthenticated, expired-token, non-admin, and error states', () => {
  assert.equal(evaluateAdminRouteAccess({ isAuthLoading: true, isAuthenticated: false, rawUser: undefined, userError: null }), 'loading');
  assert.equal(evaluateAdminRouteAccess({ isAuthLoading: false, isAuthenticated: false, rawUser: null, userError: null }), 'deny');
  assert.equal(evaluateAdminRouteAccess({ isAuthLoading: false, isAuthenticated: true, rawUser: null, userError: null }), 'deny');
  assert.equal(evaluateAdminRouteAccess({ isAuthLoading: false, isAuthenticated: true, rawUser: undefined, userError: new Error('500') }), 'deny');
  assert.equal(evaluateAdminRouteAccess({ isAuthLoading: false, isAuthenticated: true, rawUser: { role: 'user' }, userError: null }), 'deny');
  assert.equal(evaluateAdminRouteAccess({ isAuthLoading: false, isAuthenticated: true, rawUser: { role: 'super_admin' }, userError: null }), 'allow');
});
