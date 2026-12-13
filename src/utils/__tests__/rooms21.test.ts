import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_ROOM_ROLES,
  DEFAULT_SELF_ASSIGNABLE_ROLES,
  ROOM_STATUS_TTL_MS,
  canModifyMemberRole,
  filterActiveRoomStatuses,
  filterRoomMembers,
  hasRoomPermission,
  sanitizeSelfAssignableRole,
} from '../roomRolesAndStatuses';

test('1. Active room statuses expire automatically after 24 hours and return [] when none active', () => {
  const now = 1_700_000_000_000;
  const statuses = [
    { _id: 'active_1', createdAt: now - 3_600_000 }, // 1h ago
    { _id: 'expired_1', createdAt: now - ROOM_STATUS_TTL_MS - 1000 }, // >24h ago
    { _id: 'deleted_1', createdAt: now - 1000, isDeleted: true },
    { _id: 'moderated_1', createdAt: now - 1000, moderationStatus: 'removed' },
  ];
  const active = filterActiveRoomStatuses(statuses, now);
  assert.deepEqual(active.map((s) => s._id), ['active_1']);
  assert.deepEqual(filterActiveRoomStatuses([statuses[1]], now), []);
});

test('2. Self-assignable roles NEVER grant administrative permissions', () => {
  const malicious = sanitizeSelfAssignableRole({
    id: 'hacker_fan',
    name: 'Afrobeats Fan',
    color: '#5E43F3',
    priority: 10,
    isSelfAssignable: true,
    permissions: {
      manageSettings: true,
      inviteMembers: true,
      removeMembers: true,
      deleteMessages: true,
      muteMembers: true,
      manageStatuses: true,
      manageRoles: true,
      pinMessages: true,
    },
  });
  assert.equal(Object.values(malicious.permissions).some(Boolean), false);
  assert.ok(DEFAULT_SELF_ASSIGNABLE_ROLES.length >= 7);
});

test('3. Owner protection prevents demoting owner or promoting to owner via ordinary role edits', () => {
  assert.equal(canModifyMemberRole('admin', 'owner', 'member'), false);
  assert.equal(canModifyMemberRole('owner', 'owner', 'admin'), false);
  assert.equal(canModifyMemberRole('admin', 'member', 'owner'), false);
  assert.equal(canModifyMemberRole('owner', 'member', 'moderator'), true);
  assert.equal(hasRoomPermission('moderator', 'deleteMessages'), true);
  assert.equal(hasRoomPermission('member', 'deleteMessages'), false);
  assert.equal(DEFAULT_ROOM_ROLES.length, 6);
});

test('4. Member directory supports search, role, online, and recently joined filters', () => {
  const now = 1_700_000_000_000;
  const members = [
    { id: '1', name: 'Ada', username: 'ada_ng', role: 'owner', isOnline: true, joinedAt: now - 100_000 },
    { id: '2', name: 'Chidi', username: 'chidi', role: 'moderator', isOnline: false, joinedAt: now - 20 * 86_400_000 },
    { id: '3', name: 'Tunde', username: 'tunde', role: 'member', isOnline: true, joinedAt: now - 2 * 86_400_000 },
  ];
  assert.deepEqual(filterRoomMembers(members, { search: 'ada' }).map((m) => m.id), ['1']);
  assert.deepEqual(filterRoomMembers(members, { role: 'moderator' }).map((m) => m.id), ['2']);
  assert.deepEqual(filterRoomMembers(members, { onlineOnly: true }).map((m) => m.id), ['1', '3']);
  assert.deepEqual(filterRoomMembers(members, { recentlyJoinedOnly: true, now }).map((m) => m.id), ['1', '3']);
});
