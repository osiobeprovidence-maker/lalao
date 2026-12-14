import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyTypingEvent,
  formatTypingStatusText,
  getTypingUsersForConversation,
  pruneExpiredTypingUsers,
  TYPING_STALE_EXPIRY_MS,
  type TypingStateMap,
} from '../typingIndicators';

const ROOT = path.resolve(import.meta.dirname, '../../..');

test('1. User A typing updates conversation state and ignores own typing events', () => {
  const now = 1_700_000_000_000;
  let state: TypingStateMap = {};
  state = applyTypingEvent(
    state,
    { conversationId: 'conv_1', userId: 'u_me', name: 'Me', isTyping: true },
    'u_me',
    now,
  );
  assert.equal(getTypingUsersForConversation(state, 'conv_1', now).length, 0);

  state = applyTypingEvent(
    state,
    { conversationId: 'conv_1', userId: 'u_providence', name: 'Providence Osiobe', isTyping: true },
    'u_me',
    now,
  );
  const typers = getTypingUsersForConversation(state, 'conv_1', now);
  assert.equal(typers.length, 1);
  assert.equal(formatTypingStatusText(typers), 'Providence is typing...');
});

test('2. Typing events are strictly isolated per conversation ID', () => {
  const now = 1_700_000_000_000;
  let state: TypingStateMap = {};
  state = applyTypingEvent(
    state,
    { conversationId: 'conv_1', userId: 'u_a', name: 'Alice', isTyping: true },
    'u_me',
    now,
  );
  assert.equal(getTypingUsersForConversation(state, 'conv_1', now).length, 1);
  assert.equal(getTypingUsersForConversation(state, 'conv_2', now).length, 0);
});

test('3. Stopping typing immediately clears the typing indicator', () => {
  const now = 1_700_000_000_000;
  let state: TypingStateMap = {};
  state = applyTypingEvent(
    state,
    { conversationId: 'conv_1', userId: 'u_a', name: 'Alice', isTyping: true },
    'u_me',
    now,
  );
  state = applyTypingEvent(
    state,
    { conversationId: 'conv_1', userId: 'u_a', name: 'Alice', isTyping: false },
    'u_me',
    now + 500,
  );
  assert.equal(getTypingUsersForConversation(state, 'conv_1', now + 500).length, 0);
  assert.equal(state.conv_1, undefined);
});

test('4. Stale typing states expire automatically after network interruption', () => {
  const now = 1_700_000_000_000;
  let state: TypingStateMap = {};
  state = applyTypingEvent(
    state,
    { conversationId: 'conv_1', userId: 'u_a', name: 'Alice', isTyping: true },
    'u_me',
    now,
  );
  assert.equal(getTypingUsersForConversation(state, 'conv_1', now + TYPING_STALE_EXPIRY_MS - 100).length, 1);
  const pruned = pruneExpiredTypingUsers(state, now + TYPING_STALE_EXPIRY_MS + 100);
  assert.equal(getTypingUsersForConversation(pruned, 'conv_1', now + TYPING_STALE_EXPIRY_MS + 100).length, 0);
});

test('5. Group conversation formatting handles 1, 2, and 3+ simultaneous typers without duplicates', () => {
  const now = 1_700_000_000_000;
  let state: TypingStateMap = {};
  state = applyTypingEvent(state, { conversationId: 'grp_1', userId: 'u_1', name: 'John Doe', isTyping: true }, 'u_me', now);
  state = applyTypingEvent(state, { conversationId: 'grp_1', userId: 'u_1', name: 'John Doe', isTyping: true }, 'u_me', now + 10);
  assert.equal(formatTypingStatusText(getTypingUsersForConversation(state, 'grp_1', now + 20)), 'John is typing...');

  state = applyTypingEvent(state, { conversationId: 'grp_1', userId: 'u_2', name: 'Sarah Obi', isTyping: true }, 'u_me', now + 30);
  assert.equal(formatTypingStatusText(getTypingUsersForConversation(state, 'grp_1', now + 40)), 'John and Sarah are typing...');

  state = applyTypingEvent(state, { conversationId: 'grp_1', userId: 'u_3', name: 'Tunde', isTyping: true }, 'u_me', now + 50);
  assert.equal(formatTypingStatusText(getTypingUsersForConversation(state, 'grp_1', now + 60)), 'Several people are typing...');
});

test('6. Discover People promotional banner is removed from MessagesView', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/messages/MessagesView.tsx'), 'utf8');
  assert.ok(!src.includes('banner-discover-people'), 'banner-discover-people must be removed from MessagesView');
  assert.ok(!src.includes('Connect and follow new members in your community'), 'Discover People promo copy must be removed');
});

test('7. Compact preview shows "Typing..." while header shows "<Name> is typing..."', () => {
  const typers = [{ userId: 'u_a', name: 'Providence Osiobe', updatedAt: Date.now() }];
  assert.equal(formatTypingStatusText(typers, { compact: true }), 'Typing...');
  assert.equal(formatTypingStatusText(typers), 'Providence is typing...');
});

test('8. Realtime client uses dedicated non-Firebase-JWT client and ref-counted singleton store', () => {
  const supaSrc = fs.readFileSync(path.join(ROOT, 'src/lib/supabase.ts'), 'utf8');
  const rtSrc = fs.readFileSync(path.join(ROOT, 'src/lib/realtimeTyping.ts'), 'utf8');
  assert.ok(supaSrc.includes('let realtimeClient: SupabaseClient | null = null;'), 'Must use dedicated realtimeClient');
  assert.ok(rtSrc.includes('class TypingRealtimeStore'), 'Must use shared singleton TypingRealtimeStore');
  assert.ok(rtSrc.includes('entry.refCount'), 'Must ref-count channels so MessagesView and ChatModal never tear each other down');
  assert.ok(rtSrc.includes("status === 'SUBSCRIBED'"), 'Must track SUBSCRIBED state and flush pending payload');
});
