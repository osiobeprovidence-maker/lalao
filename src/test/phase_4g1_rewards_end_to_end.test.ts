import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { handleWalletRecoveryOperation } from '../../supabase/functions/_shared/walletRecoveryHandlers.ts';

test('Phase 4G-1: getUserRewardBalance returns full zero-safe shape for users with no reward balance record', async () => {
  const emptyAdmin = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
          limit: async () => ({ data: [], error: null }),
        }),
      }),
    }),
  };
  const res = await handleWalletRecoveryOperation({
    operation: 'getUserRewardBalance',
    payload: {},
    admin: emptyAdmin,
    currentUser: { _id: 'usr_new', role: 'user' },
  });
  assert.equal(res?.status, 200);
  assert.deepEqual(await res?.json(), {
    balance: 0,
    availablePoints: 0,
    pendingPoints: 0,
    totalEarned: 0,
    totalRedeemed: 0,
    lifetimePoints: 0,
  });
});

test('Phase 4G-1: getUserRewardBalance computes real available, pending, redeemed, and lifetime points and rejects unauthenticated', async () => {
  const unauth = await handleWalletRecoveryOperation({
    operation: 'getUserRewardBalance',
    payload: {},
    admin: {},
    currentUser: null,
  });
  assert.equal(unauth?.status, 401);

  const mockAdmin = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { rewardPoints: 450 }, error: null }),
          limit: async () => ({
            data: [
              { pointsCost: 100, status: 'pending' },
              { pointsCost: 250, status: 'fulfilled' },
            ],
            error: null,
          }),
        }),
      }),
    }),
  };
  const res = await handleWalletRecoveryOperation({
    operation: 'getUserRewardBalance',
    payload: {},
    admin: mockAdmin,
    currentUser: { _id: 'usr_1', role: 'user' },
  });
  assert.equal(res?.status, 200);
  assert.deepEqual(await res?.json(), {
    balance: 450,
    availablePoints: 450,
    pendingPoints: 100,
    totalEarned: 700,
    totalRedeemed: 250,
    lifetimePoints: 700,
  });
});

test('Phase 4G-1: RewardsPage has no unguarded rewardBalance.*.toLocaleString() calls', () => {
  const src = fs.readFileSync('src/components/rewards/RewardsPage.tsx', 'utf8');
  assert.equal(/rewardBalance\.[a-zA-Z]+\.toLocaleString\(/.test(src), false, 'All rewardBalance numeric fields must be safely guarded before toLocaleString()');
});
