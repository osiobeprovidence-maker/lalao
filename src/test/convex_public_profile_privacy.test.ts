import assert from 'node:assert/strict';
import { getUserByUsername } from '../../convex/users';

const verificationExpiresAt = Date.now() + 60_000;
const user = {
  _id: 'convex-public-profile-user',
  name: 'Public Profile',
  username: 'public-profile',
  avatarUrl: 'https://images.example.invalid/avatar.png',
  verificationTier: 'verified',
  verificationStatus: 'active',
  verificationExpiresAt,
  birthDateVisibility: 'private',
};

const ctx = {
  db: {
    query: (table: string) => {
      assert.equal(table, 'users');
      return {
        withIndex: (index: string, build: (query: { eq: (field: string, value: string) => unknown }) => unknown) => {
          assert.equal(index, 'by_username');
          build({ eq: (field, value) => {
            assert.equal(field, 'username');
            assert.equal(value, 'public-profile');
            return undefined;
          } });
          return { collect: async () => [user] };
        },
      };
    },
  },
  storage: { getUrl: async () => null },
};

const handler = (getUserByUsername as unknown as {
  _handler: (context: typeof ctx, args: { username: string }) => Promise<Record<string, unknown> | null>;
})._handler;
const profile = await handler(ctx, { username: 'public-profile' });

assert.equal(profile?.username, 'public-profile');
assert.equal(profile?.isVerified, true, 'expiry remains part of the internal active-verification calculation');
assert.equal('verificationExpiresAt' in (profile ?? {}), false, 'public Convex profile responses do not expose expiry');

console.log('Convex public profile privacy test passed.');
