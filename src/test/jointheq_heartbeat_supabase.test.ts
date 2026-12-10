import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canManageSubscriptionListing,
  canRecordRoomHeartbeat,
  canReserveSlot,
  validateSubscriptionListingInput,
} from '../../supabase/functions/_shared/jointheqHeartbeatPolicy.ts';
import { JOINTHEQ_OPERATIONS, JOINTHEQ_HEARTBEAT_OPERATIONS } from '../../supabase/functions/_shared/jointheqHeartbeatHandlers.ts';

test('JointheQ: only page owner or admin can manage subscription listings', () => {
  assert.equal(canManageSubscriptionListing('u1', 'u1'), true);
  assert.equal(canManageSubscriptionListing('u2', 'u1', 'user'), false);
  assert.equal(canManageSubscriptionListing('u2', 'u1', 'admin'), true);
});

test('JointheQ: listing input validation enforces title, non-negative price, and valid slot bounds', () => {
  assert.equal(validateSubscriptionListingInput({ title: '', pricePerSlot: 1000, totalSlots: 5 }).ok, false);
  assert.equal(validateSubscriptionListingInput({ title: 'Netflix Plan', pricePerSlot: -1, totalSlots: 5 }).ok, false);
  assert.equal(validateSubscriptionListingInput({ title: 'Netflix Plan', pricePerSlot: 2500, totalSlots: 0 }).ok, false);
  assert.equal(validateSubscriptionListingInput({ title: 'Netflix Plan', pricePerSlot: 2500, totalSlots: 4 }).ok, true);
});

test('JointheQ: slot reservation requires active listing and available slots', () => {
  assert.equal(canReserveSlot({ listingStatus: 'paused', availableSlots: 3 }).ok, false);
  assert.equal(canReserveSlot({ listingStatus: 'active', availableSlots: 0 }).ok, false);
  assert.equal(canReserveSlot({ listingStatus: 'active', availableSlots: 2 }).ok, true);
});

test('Room Heartbeat: enforces active room and membership authorization', () => {
  const room = { isChatroom: true, chatroomStatus: 'active', creatorId: 'u_owner', memberIds: ['u_owner', 'u_member'] };
  assert.equal(canRecordRoomHeartbeat({ userId: 'u_member', room }).ok, true);
  const denied = canRecordRoomHeartbeat({ userId: 'u_stranger', room });
  assert.equal(denied.ok, false);
  if ('status' in denied) assert.equal(denied.status, 403);
  const inactive = canRecordRoomHeartbeat({ userId: 'u_owner', room: { ...room, chatroomStatus: 'inactive' } });
  assert.equal(inactive.ok, false);
  if ('status' in inactive) assert.equal(inactive.status, 404);
});

test('JointheQ & heartbeat operation registries are complete', () => {
  assert.equal(JOINTHEQ_OPERATIONS.length, 10);
  assert.equal(JOINTHEQ_HEARTBEAT_OPERATIONS.length, 11);
});
