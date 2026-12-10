import assert from 'node:assert/strict';
import { isAvailableChatroom } from '../../convex/groupAccess';

assert.equal(isAvailableChatroom('active', 'public', false), true, 'active public rooms are discoverable');
assert.equal(isAvailableChatroom('active', 'private_discoverable', false), false, 'private rooms are hidden from non-members');
assert.equal(isAvailableChatroom('active', 'private_discoverable', true), true, 'private rooms are visible to members');
assert.equal(isAvailableChatroom('active', 'private_hidden', false), false, 'hidden rooms are hidden from non-members');
assert.equal(isAvailableChatroom('active', 'private_hidden', true), true, 'hidden rooms remain available to members');
assert.equal(isAvailableChatroom('inactive', 'public', true), false, 'ended rooms are never available');
assert.equal(isAvailableChatroom(undefined, 'public', false), true, 'legacy rooms default to active');
assert.equal(isAvailableChatroom('active', undefined, false), false, 'rooms without visibility default to private');

console.log('Chatroom availability honors active status and member-only private visibility.');
