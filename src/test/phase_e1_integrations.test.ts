import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePlumRoomyOperation, ROOMY_OPERATIONS } from '../../supabase/functions/_shared/plumRoomyHandlers.ts';
import { handleSocialRecoveryOperation, SOCIAL_RECOVERY_OPERATIONS } from '../../supabase/functions/_shared/socialRecoveryHandlers.ts';

test('Phase E1: ensureRoomyOrganization and sendTestNotification are registered', () => {
  assert.ok((ROOMY_OPERATIONS as readonly string[]).includes('ensureRoomyOrganization'));
  assert.ok((SOCIAL_RECOVERY_OPERATIONS as readonly string[]).includes('sendTestNotification'));
});

test('Phase E1: unauthenticated requests to ensureRoomyOrganization and sendTestNotification return 401', async () => {
  const r1 = await handlePlumRoomyOperation({ operation: 'ensureRoomyOrganization', payload: {}, admin: {}, currentUser: null });
  assert.equal(r1?.status, 401);

  const r2 = await handleSocialRecoveryOperation({ operation: 'sendTestNotification', payload: {}, admin: {}, currentUser: null });
  assert.equal(r2?.status, 401);
});

test('Phase E1: sendTestNotification inserts notification and returns 500 on DB error', async () => {
  const okAdmin = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({ limit: async () => ({ data: [{ _id: 'sub1' }] }) }),
          limit: async () => ({ data: [{ _id: 'tok1' }] }),
        }),
      }),
      insert: async () => ({ error: null }),
    }),
  };
  const ok = await handleSocialRecoveryOperation({
    operation: 'sendTestNotification',
    payload: {},
    admin: okAdmin,
    currentUser: { _id: 'u1', role: 'user' },
  });
  assert.equal(ok?.status, 200);
  const body = await ok?.json();
  assert.equal(body.inAppCreated, true);
  assert.equal(body.pushDispatched, false);
  assert.equal(body.pushStatus, 'no_eligible_token');

  const failAdmin = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({ limit: async () => ({ data: [] }) }),
          limit: async () => ({ data: [] }),
        }),
      }),
      insert: async () => ({ error: { message: 'db error' } }),
    }),
  };
  const fail = await handleSocialRecoveryOperation({
    operation: 'sendTestNotification',
    payload: {},
    admin: failAdmin,
    currentUser: { _id: 'u1', role: 'user' },
  });
  assert.equal(fail?.status, 500);
});
