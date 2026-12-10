import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCurrentUserQueryError, evaluateAdminRouteAccess } from '../hooks/useCurrentUserQuery.ts';

test('Guest & expired-token flows: HTTP 401 resolves to explicit unauthenticated state (data=null, error=null)', () => {
  const err401 = Object.assign(new Error('Unauthorized.'), { status: 401 });
  const result = classifyCurrentUserQueryError(err401);
  assert.equal(result.data, null);
  assert.equal(result.error, null);
});

test('Genuine network or 5xx errors remain distinguishable from HTTP 401 and are not suppressed', () => {
  const netErr = new Error('Failed to fetch');
  const netRes = classifyCurrentUserQueryError(netErr);
  assert.equal(netRes.data, undefined);
  assert.equal(netRes.error?.message, 'Failed to fetch');

  const err500 = Object.assign(new Error('Internal server error'), { status: 500 });
  const res500 = classifyCurrentUserQueryError(err500);
  assert.equal(res500.data, undefined);
  assert.equal(res500.error?.message, 'Internal server error');
});

test('AdminRoute access decisions: loading, unauthenticated, expired token, non-admin, authorized admin, and error fail-closed', () => {
  // Session restoration while auth is loading
  assert.equal(
    evaluateAdminRouteAccess({ isAuthLoading: true, isAuthenticated: false, rawUser: undefined, userError: null }),
    'loading',
  );

  // Unauthenticated visitor opening /admin -> deny immediately (no hang)
  assert.equal(
    evaluateAdminRouteAccess({ isAuthLoading: false, isAuthenticated: false, rawUser: null, userError: null }),
    'deny',
  );

  // Expired/missing token resolved via 401 -> rawUser=null -> deny immediately (no hang)
  assert.equal(
    evaluateAdminRouteAccess({ isAuthLoading: false, isAuthenticated: true, rawUser: null, userError: null }),
    'deny',
  );

  // Genuine network/500 error while authenticated -> fail closed (deny, never hang or grant)
  assert.equal(
    evaluateAdminRouteAccess({ isAuthLoading: false, isAuthenticated: true, rawUser: undefined, userError: new Error('Network error') }),
    'deny',
  );

  // Authenticated non-admin opening /admin -> deny
  assert.equal(
    evaluateAdminRouteAccess({ isAuthLoading: false, isAuthenticated: true, rawUser: { _id: 'u1', role: 'user' }, userError: null }),
    'deny',
  );

  // Authorized admin / super_admin / editor opening /admin -> allow
  assert.equal(
    evaluateAdminRouteAccess({ isAuthLoading: false, isAuthenticated: true, rawUser: { _id: 'a1', role: 'super_admin' }, userError: null }),
    'allow',
  );
  assert.equal(
    evaluateAdminRouteAccess({ isAuthLoading: false, isAuthenticated: true, rawUser: { _id: 'a2', role: 'admin' }, userError: null }),
    'allow',
  );
});
