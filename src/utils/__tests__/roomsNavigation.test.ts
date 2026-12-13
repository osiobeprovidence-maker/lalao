import assert from 'node:assert/strict';
import test from 'node:test';

interface RoomRecord {
  _id: string;
  visibility: 'public' | 'private';
  requiresJoinApproval?: boolean;
  memberIds: string[];
}

interface ConversationRecord {
  _id: string;
  groupId: string;
  participantIds: string[];
}

function resolveRoomJoinAndConversation(
  group: RoomRecord,
  existingConv: ConversationRecord | null,
  currentUserId: string,
): { status: 'joined' | 'pending'; conversationId: string | null; insertedMember: boolean; createdConversation: boolean } {
  const alreadyMember = group.memberIds.includes(currentUserId);
  if (alreadyMember) {
    return {
      status: 'joined',
      conversationId: existingConv?._id ?? null,
      insertedMember: false,
      createdConversation: false,
    };
  }
  if (group.visibility === 'public' && !group.requiresJoinApproval) {
    group.memberIds = [...new Set([...group.memberIds, currentUserId])];
    if (existingConv && !existingConv.participantIds.includes(currentUserId)) {
      existingConv.participantIds = [...new Set([...existingConv.participantIds, currentUserId])];
    }
    return {
      status: 'joined',
      conversationId: existingConv?._id ?? null,
      insertedMember: true,
      createdConversation: false,
    };
  }
  return {
    status: 'pending',
    conversationId: null,
    insertedMember: false,
    createdConversation: false,
  };
}

test('1 & 6: Existing member clicking View Room opens canonical conversation without duplicates', () => {
  const room: RoomRecord = { _id: 'grp_heylalao', visibility: 'public', memberIds: ['u_1', 'u_2'] };
  const conv: ConversationRecord = { _id: 'conv_heylalao', groupId: 'grp_heylalao', participantIds: ['u_1', 'u_2'] };

  const res = resolveRoomJoinAndConversation(room, conv, 'u_1');
  assert.equal(res.status, 'joined');
  assert.equal(res.conversationId, 'conv_heylalao');
  assert.equal(res.insertedMember, false);
  assert.equal(res.createdConversation, false);
  assert.equal(room.memberIds.length, 2);
});

test('4: New member joining public room gets added once and receives existing conversationId', () => {
  const room: RoomRecord = { _id: 'grp_heylalao', visibility: 'public', memberIds: ['u_1'] };
  const conv: ConversationRecord = { _id: 'conv_heylalao', groupId: 'grp_heylalao', participantIds: ['u_1'] };

  const res = resolveRoomJoinAndConversation(room, conv, 'u_new');
  assert.equal(res.status, 'joined');
  assert.equal(res.conversationId, 'conv_heylalao');
  assert.equal(res.insertedMember, true);
  assert.equal(res.createdConversation, false);
  assert.ok(conv.participantIds.includes('u_new'));
});

test('9: Unauthorized user cannot enter private room directly', () => {
  const room: RoomRecord = { _id: 'grp_priv', visibility: 'private', memberIds: ['u_owner'] };
  const conv: ConversationRecord = { _id: 'conv_priv', groupId: 'grp_priv', participantIds: ['u_owner'] };

  const res = resolveRoomJoinAndConversation(room, conv, 'u_stranger');
  assert.equal(res.status, 'pending');
  assert.equal(res.conversationId, null);
  assert.equal(res.insertedMember, false);
});
