import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DELETE_CHAT_CONFIRM_DESCRIPTION,
  DELETE_CHAT_CONFIRM_TITLE,
  filterMessagesByUserDeletedAt,
  isConversationVisibleForUser,
  partitionConversationsByArchive,
  searchConversationMessages,
  sortConversationsWithPins,
} from '../chatManagement';

test('1-2. Per-user Delete Chat hides history for User A while preserving complete history for User B', () => {
  const sharedMessages = [
    { id: 'm1', createdAt: 1000, text: 'Hello' },
    { id: 'm2', createdAt: 2000, text: 'How are you?' },
  ];
  const userADeletedAt = 2500;
  const userBDeletedAt = null;

  assert.equal(filterMessagesByUserDeletedAt(sharedMessages, userADeletedAt).length, 0);
  assert.equal(isConversationVisibleForUser(sharedMessages, userADeletedAt), false);

  // User B still sees every message and the conversation
  assert.equal(filterMessagesByUserDeletedAt(sharedMessages, userBDeletedAt).length, 2);
  assert.equal(isConversationVisibleForUser(sharedMessages, userBDeletedAt), true);
});

test('4-6. New message after User A deletes chat makes conversation reappear with ONLY new messages', () => {
  const userADeletedAt = 2500;
  const messagesAfterNewReply = [
    { id: 'm1', createdAt: 1000, text: 'Old message 1' },
    { id: 'm2', createdAt: 2000, text: 'Old message 2' },
    { id: 'm3', createdAt: 3500, text: 'Brand new message' },
  ];

  assert.equal(isConversationVisibleForUser(messagesAfterNewReply, userADeletedAt), true);
  const visibleToA = filterMessagesByUserDeletedAt(messagesAfterNewReply, userADeletedAt);
  assert.equal(visibleToA.length, 1);
  assert.equal(visibleToA[0].id, 'm3');
});

test('7-8. Archive partitions conversations cleanly and Pinned chats stay on top', () => {
  const convs = [
    { id: 'c1', isArchived: false, isPinned: false, pinnedAt: null, updatedAt: 5000 },
    { id: 'c2', isArchived: false, isPinned: true, pinnedAt: 3000, updatedAt: 2000 },
    { id: 'c3', isArchived: true, isPinned: false, pinnedAt: null, updatedAt: 9000 },
    { id: 'c4', isArchived: false, isPinned: true, pinnedAt: 4000, updatedAt: 1000 },
  ];

  const { active, archived } = partitionConversationsByArchive(convs);
  assert.deepEqual(active.map((c) => c.id), ['c4', 'c2', 'c1']);
  assert.deepEqual(archived.map((c) => c.id), ['c3']);

  const sorted = sortConversationsWithPins(active);
  assert.deepEqual(sorted.map((c) => c.id), ['c4', 'c2', 'c1']);
});

test('10. Search Conversation finds matching messages by text or filename case-insensitively', () => {
  const msgs: any[] = [
    { id: 'm1', text: 'Meet at Lagos Island', timestamp: '10:00 AM' },
    { id: 'm2', text: 'Sounds great!', timestamp: '10:01 AM' },
    { id: 'm3', text: '', fileName: 'lagos-ticket.pdf', timestamp: '10:02 AM' },
  ];

  const matches = searchConversationMessages(msgs, 'LAGOS');
  assert.deepEqual(matches.map((m) => m.id), ['m1', 'm3']);
  assert.deepEqual(searchConversationMessages(msgs, '   '), []);
});

test('9 & 11-12. Confirmation copy and backend per-user conversationUserStates handlers are wired cleanly', () => {
  assert.equal(DELETE_CHAT_CONFIRM_TITLE, 'Delete this conversation?');
  assert.match(DELETE_CHAT_CONFIRM_DESCRIPTION, /other person will still have their conversation/i);

  const appSocialPath = path.resolve(process.cwd(), 'supabase/functions/app-social/index.ts');
  const src = fs.readFileSync(appSocialPath, 'utf8');
  assert.match(src, /'deleteConversationForUser'/);
  assert.match(src, /'archiveConversation'/);
  assert.match(src, /'pinConversation'/);
  assert.match(src, /'muteConversation'/);
  assert.match(src, /'markConversationUnread'/);
  assert.match(src, /from\('conversationUserStates'\)/);
  // Ensure deleteConversationForUser never deletes from messages table
  assert.doesNotMatch(src, /deleteConversationForUser[\s\S]{0,400}\.from\('messages'\)\.delete\(/);
});
