import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

test('UserProfileModal strips leading @ on username lookup and does not auto-close when liveUser is null', () => {
  const src = readFileSync(resolve('src/components/profile/UserProfileModal.tsx'), 'utf8');
  assert.ok(
    src.includes("activeUserProfile.username.replace(/^@/, '').trim()"),
    'UserProfileModal must normalize leading @ before querying getUserByUsername',
  );
  assert.ok(
    !src.includes('else if (liveUser === null && activeUserProfile?.id !== currentUser.id)'),
    'UserProfileModal must not auto-close the modal when liveUser returns null',
  );
});
