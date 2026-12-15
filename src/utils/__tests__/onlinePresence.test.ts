import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearAllSessionsForUser,
  createEmptyPresenceState,
  formatLastSeenLabel,
  getOnlineUserIds,
  isUserOnline,
  PRESENCE_EXPIRY_TTL_MS,
  pruneExpiredPresenceSessions,
  registerPresenceSession,
  unregisterPresenceSession,
} from '../onlinePresence';

const ROOT = path.resolve(import.meta.dirname, '../../..');

test('1. User becomes online after connecting with an authenticated session', () => {
  const now = 1_700_000_000_000;
  let state = createEmptyPresenceState();
  state = registerPresenceSession(state, { userId: 'u_1', sessionId: 'sess_a', now });
  assert.equal(isUserOnline(state, 'u_1', now), true);
  assert.equal(formatLastSeenLabel({ isOnline: true, now }), 'Online');
});

test('2. User becomes offline after disconnecting their only session', () => {
  const now = 1_700_000_000_000;
  let state = createEmptyPresenceState();
  state = registerPresenceSession(state, { userId: 'u_1', sessionId: 'sess_a', now });
  state = unregisterPresenceSession(state, { userId: 'u_1', sessionId: 'sess_a', now: now + 5000 });
  assert.equal(isUserOnline(state, 'u_1', now + 5000), false);
  assert.equal(state.lastSeenByUser['u_1'], now + 5000);
});

test('3. Stale heartbeat expires automatically after TTL', () => {
  const now = 1_700_000_000_000;
  let state = createEmptyPresenceState();
  state = registerPresenceSession(state, { userId: 'u_1', sessionId: 'sess_a', now });
  assert.equal(isUserOnline(state, 'u_1', now + PRESENCE_EXPIRY_TTL_MS - 1000), true);
  const pruned = pruneExpiredPresenceSessions(state, now + PRESENCE_EXPIRY_TTL_MS + 1000);
  assert.equal(isUserOnline(pruned, 'u_1', now + PRESENCE_EXPIRY_TTL_MS + 1000), false);
  assert.equal(pruned.lastSeenByUser['u_1'], now);
});

test('4. User signs out clears all sessions immediately', () => {
  const now = 1_700_000_000_000;
  let state = createEmptyPresenceState();
  state = registerPresenceSession(state, { userId: 'u_1', sessionId: 'sess_a', now });
  state = registerPresenceSession(state, { userId: 'u_1', sessionId: 'sess_b', now });
  state = clearAllSessionsForUser(state, 'u_1', now + 2000);
  assert.equal(isUserOnline(state, 'u_1', now + 2000), false);
});

test('5 & 6. Multiple devices/tabs stay synchronized; closing one tab keeps user ONLINE', () => {
  const now = 1_700_000_000_000;
  let state = createEmptyPresenceState();
  state = registerPresenceSession(state, { userId: 'u_1', sessionId: 'phone_1', now });
  state = registerPresenceSession(state, { userId: 'u_1', sessionId: 'laptop_tab_1', now });
  state = unregisterPresenceSession(state, { userId: 'u_1', sessionId: 'laptop_tab_1', now: now + 1000 });
  assert.equal(isUserOnline(state, 'u_1', now + 1000), true);
  state = unregisterPresenceSession(state, { userId: 'u_1', sessionId: 'phone_1', now: now + 2000 });
  assert.equal(isUserOnline(state, 'u_1', now + 2000), false);
});

test('7 & 8. Reconnection restores online status and network drop does not leave stale status', () => {
  const now = 1_700_000_000_000;
  let state = createEmptyPresenceState();
  state = registerPresenceSession(state, { userId: 'u_1', sessionId: 'sess_a', now });
  const afterDrop = pruneExpiredPresenceSessions(state, now + PRESENCE_EXPIRY_TTL_MS + 5000);
  assert.equal(isUserOnline(afterDrop, 'u_1', now + PRESENCE_EXPIRY_TTL_MS + 5000), false);
  const afterReconnect = registerPresenceSession(afterDrop, {
    userId: 'u_1',
    sessionId: 'sess_a',
    now: now + PRESENCE_EXPIRY_TTL_MS + 10_000,
  });
  assert.equal(isUserOnline(afterReconnect, 'u_1', now + PRESENCE_EXPIRY_TTL_MS + 10_000), true);
});

test('9-11. Last-seen formatting respects privacy, blocks, and never fabricates timestamps', () => {
  const now = 1_700_000_000_000;
  assert.equal(formatLastSeenLabel({ isOnline: false, lastSeenAt: null, now }), null);
  assert.equal(formatLastSeenLabel({ isOnline: false, lastSeenAt: now - 30_000, now }), 'Last seen just now');
  assert.equal(formatLastSeenLabel({ isOnline: false, lastSeenAt: now - 5 * 60_000, now }), 'Last seen 5 minutes ago');
  assert.equal(formatLastSeenLabel({ isOnline: false, lastSeenAt: now - 2 * 3600_000, now }), 'Last seen 2 hours ago');
  assert.equal(formatLastSeenLabel({ isOnline: false, lastSeenAt: now - 5 * 60_000, now, hideLastSeen: true }), null);
  assert.equal(formatLastSeenLabel({ isOnline: true, lastSeenAt: now, now, isBlocked: true }), null);
  assert.equal(getOnlineUserIds(registerPresenceSession(createEmptyPresenceState(), { userId: 'u_2', sessionId: 's', now }), now).has('u_2'), true);
});

test('12. Unauthenticated users cannot publish false presence and backend does not trust stale DB isOnline boolean', () => {
  const now = 1_700_000_000_000;
  let state = createEmptyPresenceState();
  state = registerPresenceSession(state, { userId: '', sessionId: 'sess_x', now });
  state = registerPresenceSession(state, { userId: null, sessionId: 'sess_x', now });
  assert.equal(getOnlineUserIds(state, now).size, 0);

  const appSocialSrc = fs.readFileSync(path.join(ROOT, 'supabase/functions/app-social/index.ts'), 'utf8');
  assert.ok(!appSocialSrc.includes('isOnline: Boolean(u.isOnline)'), 'Backend must not return stale users.isOnline boolean');
});
