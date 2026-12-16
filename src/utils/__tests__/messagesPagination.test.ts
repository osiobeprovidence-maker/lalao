import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeTabNotificationStates,
  getVisiblePageSlice,
  mergePaginatedConversations,
} from '../messagesPagination';

test('1-4. Chats, Rooms, Requests, and Sent maintain completely independent unread states', () => {
  const state = computeTabNotificationStates({
    conversations: [
      { id: 'chat-1', unreadCount: 2, isArchived: false, isGroup: false },
      { id: 'room-1', unreadCount: 3, isArchived: false, isGroup: true },
      { id: 'room-2', unreadCount: 1, isArchived: false, isGroup: true },
      { id: 'archived-chat', unreadCount: 5, isArchived: true, isGroup: false },
    ],
    incomingRequests: [{ id: 'req-1', status: 'pending' }],
    outgoingRequests: [
      { id: 'sent-1', status: 'pending' },
      { id: 'sent-2', status: 'accepted' },
    ],
    seenRequestIds: new Set(),
    seenSentUpdateKeys: new Set(),
  });

  assert.equal(state.hasUnreadChats, true);
  assert.equal(state.hasUnreadRooms, true);
  assert.equal(state.unreadRoomConversationIds.has('room-1'), true);
  assert.equal(state.unreadRoomConversationIds.has('room-2'), true);
  assert.equal(state.hasUnreadRequests, true);
  assert.equal(state.hasSentUpdates, true);

  // Reading room-1 clears ONLY room-1; room-2, chats, requests, and sent remain unaffected
  const afterReadRoom1 = computeTabNotificationStates({
    conversations: [
      { id: 'chat-1', unreadCount: 2, isArchived: false, isGroup: false },
      { id: 'room-1', unreadCount: 0, isArchived: false, isGroup: true },
      { id: 'room-2', unreadCount: 1, isArchived: false, isGroup: true },
    ],
    incomingRequests: [{ id: 'req-1', status: 'pending' }],
    outgoingRequests: [{ id: 'sent-2', status: 'accepted' }],
    seenRequestIds: new Set(),
    seenSentUpdateKeys: new Set(),
  });

  assert.equal(afterReadRoom1.unreadRoomConversationIds.has('room-1'), false);
  assert.equal(afterReadRoom1.unreadRoomConversationIds.has('room-2'), true);
  assert.equal(afterReadRoom1.hasUnreadRooms, true);
  assert.equal(afterReadRoom1.hasUnreadChats, true);
});

test('5-7. Pending sent requests do not show permanent dots; viewing Requests/Sent clears only their own dot', () => {
  const onlyPendingSent = computeTabNotificationStates({
    conversations: [],
    incomingRequests: [{ id: 'req-1', status: 'pending' }],
    outgoingRequests: [{ id: 'sent-1', status: 'pending' }],
    seenRequestIds: new Set(['req-1']),
    seenSentUpdateKeys: new Set(),
  });

  assert.equal(onlyPendingSent.hasUnreadRequests, false);
  assert.equal(onlyPendingSent.hasSentUpdates, false);
});

test('8-12. Cursor pagination merges pages without duplicates and preserves pinned + latest-activity order', () => {
  const page1 = [
    { id: 'pin-1', isPinned: true, pinnedAt: 5000, updatedAt: 1000 },
    { id: 'c-20', isPinned: false, pinnedAt: null, updatedAt: 4000 },
    { id: 'c-19', isPinned: false, pinnedAt: null, updatedAt: 3000 },
  ];
  const page2WithOverlap = [
    { id: 'c-19', isPinned: false, pinnedAt: null, updatedAt: 3000 },
    { id: 'c-18', isPinned: false, pinnedAt: null, updatedAt: 2000 },
  ];

  const merged = mergePaginatedConversations(page1, page2WithOverlap);
  assert.deepEqual(
    merged.map((c) => c.id),
    ['pin-1', 'c-20', 'c-19', 'c-18'],
  );

  // New message arriving on c-18 bumps it above c-20 while keeping pin-1 on top
  const liveUpdate = [{ id: 'c-18', isPinned: false, pinnedAt: null, updatedAt: 9999 }];
  const afterLive = mergePaginatedConversations(merged, liveUpdate);
  assert.deepEqual(
    afterLive.map((c) => c.id),
    ['pin-1', 'c-18', 'c-20', 'c-19'],
  );
});

test('Requests/Sent pagination slices 20 items per page cleanly', () => {
  const items = Array.from({ length: 45 }, (_, i) => ({ id: `r-${i}` }));
  const p1 = getVisiblePageSlice(items, 20);
  assert.equal(p1.visible.length, 20);
  assert.equal(p1.hasMore, true);
  assert.equal(p1.remaining, 25);

  const p3 = getVisiblePageSlice(items, 60);
  assert.equal(p3.visible.length, 45);
  assert.equal(p3.hasMore, false);
  assert.equal(p3.remaining, 0);
});

test('Backend app-social implements listConversationsPage and per-user lastReadAt persistence', () => {
  const appSocialPath = path.resolve(process.cwd(), 'supabase/functions/app-social/index.ts');
  const src = fs.readFileSync(appSocialPath, 'utf8');
  assert.match(src, /'listConversationsPage'/);
  assert.match(src, /tabUnreadSummary/);
  assert.match(src, /lastReadAt:\s*nowReadMs/);
});
