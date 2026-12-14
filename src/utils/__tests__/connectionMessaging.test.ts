import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveConnectionState,
  canPrivateMessage,
  type ConnectionRequestRecord,
  type UserBlockRecord,
} from '../connectionMessaging';

test('1. User A cannot message User B without an accepted connection (even if following)', () => {
  const res = canPrivateMessage({
    viewerId: 'userA',
    targetUserId: 'userB',
    requests: [],
    blocks: [],
    hasExistingConversation: false,
  });
  assert.equal(res.allowed, false);
  assert.equal(res.state, 'not_connected');
});

test('2 & 6. Pending request shows request_sent to sender, request_received to receiver, and blocks messaging', () => {
  const reqs: ConnectionRequestRecord[] = [
    {
      id: 'req_1',
      senderId: 'userA',
      receiverId: 'userB',
      status: 'pending',
      createdAt: 1000,
      updatedAt: 1000,
    },
  ];
  const senderCheck = canPrivateMessage({
    viewerId: 'userA',
    targetUserId: 'userB',
    requests: reqs,
    blocks: [],
  });
  const receiverCheck = canPrivateMessage({
    viewerId: 'userB',
    targetUserId: 'userA',
    requests: reqs,
    blocks: [],
  });
  assert.equal(senderCheck.allowed, false);
  assert.equal(senderCheck.state, 'request_sent');
  assert.equal(receiverCheck.allowed, false);
  assert.equal(receiverCheck.state, 'request_received');
});

test('5. Accepted connection enables mutual private messaging', () => {
  const reqs: ConnectionRequestRecord[] = [
    {
      id: 'req_1',
      senderId: 'userA',
      receiverId: 'userB',
      status: 'accepted',
      createdAt: 1000,
      updatedAt: 2000,
    },
  ];
  assert.equal(
    canPrivateMessage({ viewerId: 'userA', targetUserId: 'userB', requests: reqs, blocks: [] }).allowed,
    true,
  );
  assert.equal(
    canPrivateMessage({ viewerId: 'userB', targetUserId: 'userA', requests: reqs, blocks: [] }).allowed,
    true,
  );
});

test('7. Declined request does not allow private messaging', () => {
  const reqs: ConnectionRequestRecord[] = [
    {
      id: 'req_1',
      senderId: 'userA',
      receiverId: 'userB',
      status: 'declined',
      createdAt: 1000,
      updatedAt: 2000,
    },
  ];
  const res = canPrivateMessage({
    viewerId: 'userA',
    targetUserId: 'userB',
    requests: reqs,
    blocks: [],
  });
  assert.equal(res.allowed, false);
  assert.equal(res.state, 'not_connected');
});

test('8. Blocking immediately revokes messaging even for previously accepted connections or existing conversations', () => {
  const reqs: ConnectionRequestRecord[] = [
    {
      id: 'req_1',
      senderId: 'userA',
      receiverId: 'userB',
      status: 'accepted',
      createdAt: 1000,
      updatedAt: 2000,
    },
  ];
  const blocks: UserBlockRecord[] = [{ blockerId: 'userB', blockedId: 'userA' }];
  const res = canPrivateMessage({
    viewerId: 'userA',
    targetUserId: 'userB',
    requests: reqs,
    blocks,
    hasExistingConversation: true,
  });
  assert.equal(res.allowed, false);
  assert.equal(res.state, 'blocked');
  assert.equal(
    resolveConnectionState({
      viewerId: 'userB',
      targetUserId: 'userA',
      requests: reqs,
      blocks,
      hasExistingConversation: true,
    }),
    'blocked',
  );
});

test('9 & 10. Existing conversations remain accessible and chatrooms remain independent of private connections', () => {
  const existingConv = canPrivateMessage({
    viewerId: 'userA',
    targetUserId: 'userB',
    requests: [],
    blocks: [],
    hasExistingConversation: true,
  });
  assert.equal(existingConv.allowed, true);

  const chatroom = canPrivateMessage({
    viewerId: 'userA',
    targetUserId: 'userC',
    requests: [],
    blocks: [],
    isGroupChat: true,
  });
  assert.equal(chatroom.allowed, true);
});
