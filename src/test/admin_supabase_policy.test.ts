import test from 'node:test';
import assert from 'node:assert/strict';
import { assertAdminRole, assertRoleChangeAllowed, buildAuditLogEntry } from '../../supabase/functions/_shared/adminPolicy.ts';
import { ADMIN_USER_OPERATIONS, handleAdminUserOperation } from '../../supabase/functions/_shared/adminUserHandlers.ts';
import { ADMIN_SOCIAL_OPERATIONS, handleAdminSocialOperation } from '../../supabase/functions/_shared/adminSocialHandlers.ts';
import { ADMIN_WALLET_OPERATIONS, handleAdminWalletOperation } from '../../supabase/functions/_shared/adminWalletHandlers.ts';

test('Admin RBAC: unauthenticated and regular users are rejected with 401/403', () => {
  const unauth = assertAdminRole(null);
  assert.equal(unauth.ok, false);
  if ('status' in unauth) assert.equal(unauth.status, 401);

  const regular = assertAdminRole({ _id: 'u_1', role: 'user' });
  assert.equal(regular.ok, false);
  if ('status' in regular) assert.equal(regular.status, 403);

  const suspendedAdmin = assertAdminRole({ _id: 'u_2', role: 'admin', isSuspended: true });
  assert.equal(suspendedAdmin.ok, false);
  if ('status' in suspendedAdmin) assert.equal(suspendedAdmin.status, 403);
});

test('Admin RBAC: moderators allowed for general admin reads, blocked for strict admin mutations', () => {
  assert.equal(assertAdminRole({ _id: 'u_mod', role: 'moderator' }).ok, true);
  const strict = assertAdminRole({ _id: 'u_mod', role: 'moderator' }, { requireStrictAdmin: true });
  assert.equal(strict.ok, false);
  if ('status' in strict) assert.equal(strict.status, 403);
});

test('Admin role changes: prevents self-promotion, invalid roles, and non-superadmin superadmin grants', () => {
  const selfChange = assertRoleChangeAllowed({ actorId: 'a1', actorRole: 'admin', targetUserId: 'a1', nextRole: 'superadmin' });
  assert.equal(selfChange.ok, false);

  const nonSuper = assertRoleChangeAllowed({ actorId: 'a1', actorRole: 'admin', targetUserId: 'u2', nextRole: 'superadmin' });
  assert.equal(nonSuper.ok, false);

  const invalidRole = assertRoleChangeAllowed({ actorId: 'a1', actorRole: 'superadmin', targetUserId: 'u2', nextRole: 'root' });
  assert.equal(invalidRole.ok, false);

  const valid = assertRoleChangeAllowed({ actorId: 'a1', actorRole: 'admin', targetUserId: 'u2', nextRole: 'moderator' });
  assert.equal(valid.ok, true);
});

test('Admin handlers reject unauthorized regular user across app-user, app-social, and app-wallet', async () => {
  const regularUser = { _id: 'u_regular', role: 'user' };
  const r1 = await handleAdminUserOperation({ operation: 'listUsers', payload: {}, admin: {}, currentUser: regularUser });
  assert.equal(r1?.status, 403);

  const r2 = await handleAdminSocialOperation({ operation: 'listReports', payload: {}, admin: {}, currentUser: regularUser });
  assert.equal(r2?.status, 403);

  const r3 = await handleAdminWalletOperation({ operation: 'createReward', payload: { title: 'Test' }, admin: {}, currentUser: regularUser });
  assert.equal(r3?.status, 403);
});

test('Audit log builder creates structured entry with actor, action, target, and metadata', () => {
  const entry = buildAuditLogEntry({
    actorId: 'admin_1',
    action: 'suspend_user',
    targetType: 'user',
    targetId: 'u_99',
    metadata: { reason: 'spam' },
    now: 1700000000000,
  });
  assert.equal(entry.adminId, 'admin_1');
  assert.equal(entry.action, 'suspend_user');
  assert.equal(entry.targetId, 'u_99');
  assert.equal(entry.createdAt, 1700000000000);
  assert.ok(String(entry._id).startsWith('audit_'));
});

test('All expected admin operation sets are registered', () => {
  assert.equal(ADMIN_USER_OPERATIONS.length, 41);
  assert.equal(ADMIN_SOCIAL_OPERATIONS.length, 22);
  assert.equal(ADMIN_WALLET_OPERATIONS.length, 18);
});
