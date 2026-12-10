import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessLiveRoom,
  canModerateLiveRoom,
  isLiveRoomMessageVisible,
  validateRoomStatusInput,
  validateRoomTopicInput,
} from '../../supabase/functions/_shared/liveRoomsPolicy.ts';

test('Live Rooms: member and owner can access active room; non-member is rejected with 403', () => {
  const room = { isChatroom: true, chatroomStatus: 'active', creatorId: 'u_owner', memberIds: ['u_owner', 'u_member'] };
  assert.deepEqual(canAccessLiveRoom({ userId: 'u_owner', room }), { ok: true });
  assert.deepEqual(canAccessLiveRoom({ userId: 'u_member', room }), { ok: true });
  const denied = canAccessLiveRoom({ userId: 'u_stranger', room });
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.equal(denied.status, 403);
});

test('Live Rooms: inactive or missing room is rejected with 404', () => {
  const inactive = canAccessLiveRoom({
    userId: 'u_owner',
    room: { isChatroom: true, chatroomStatus: 'inactive', creatorId: 'u_owner', memberIds: ['u_owner'] },
  });
  assert.equal(inactive.ok, false);
  if (!inactive.ok) assert.equal(inactive.status, 404);
});

test('Live Rooms: only owner, admin, moderator, or global admin can moderate (pin/unpin/extend)', () => {
  assert.equal(canModerateLiveRoom('owner'), true);
  assert.equal(canModerateLiveRoom('admin'), true);
  assert.equal(canModerateLiveRoom('moderator'), true);
  assert.equal(canModerateLiveRoom('member', 'admin'), true);
  assert.equal(canModerateLiveRoom('member', 'user'), false);
  assert.equal(canModerateLiveRoom(null, 'user'), false);
});

test('Live Rooms: topic and status input validation rejects empty and oversized payloads', () => {
  assert.equal(validateRoomTopicInput('   ').ok, false);
  assert.equal(validateRoomTopicInput('a'.repeat(121)).ok, false);
  assert.equal(validateRoomTopicInput('Weekend Plans', 'Meetup details').ok, true);
  assert.equal(validateRoomStatusInput('', '').ok, false);
  assert.equal(validateRoomStatusInput('a'.repeat(501)).ok, false);
  assert.equal(validateRoomStatusInput('Live now!').ok, true);
});

test('Live Rooms: pinned, active-topic, and mentioned messages remain visible after expiry', () => {
  const now = 10_000;
  assert.equal(isLiveRoomMessageVisible({ message: { expiresAt: 5_000 }, isMentionedRecipient: false, now }), false);
  assert.equal(isLiveRoomMessageVisible({ message: { expiresAt: 5_000 }, isMentionedRecipient: true, now }), true);
  assert.equal(isLiveRoomMessageVisible({ message: { expiresAt: 5_000, pinnedAt: 1_000 }, isMentionedRecipient: false, now }), true);
  assert.equal(
    isLiveRoomMessageVisible({ message: { expiresAt: 5_000, topicId: 't1' }, isMentionedRecipient: false, isActiveTopic: true, now }),
    true,
  );
});
