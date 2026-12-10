import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { handleWalletRecoveryOperation } from '../../supabase/functions/_shared/walletRecoveryHandlers.ts';
import { handleSocialRecoveryOperation } from '../../supabase/functions/_shared/socialRecoveryHandlers.ts';

const sql = fs.readFileSync('supabase/migrations/20261201000000_jointheq_atomic_rpcs.sql', 'utf8');

test('Batch 6.1: all 4 SECURITY DEFINER RPCs pin search_path and restrict EXECUTE to service_role only', () => {
  const fns = [
    'public.lalao_jointheq_reserve_slot(text, text, bigint)',
    'public.lalao_jointheq_join_via_wallet(text, text, text, bigint)',
    'public.lalao_claim_reward(text, text, bigint)',
    'public.lalao_redeem_egg_reward(text, text, bigint)',
  ];
  assert.equal((sql.match(/SET search_path = public, pg_temp/g) ?? []).length, 4);
  for (const fn of fns) {
    assert.ok(sql.includes(`REVOKE ALL ON FUNCTION ${fn} FROM PUBLIC, anon, authenticated;`), `Missing REVOKE for ${fn}`);
    assert.ok(sql.includes(`GRANT EXECUTE ON FUNCTION ${fn} TO service_role;`), `Missing GRANT for ${fn}`);
  }
});

test('Batch 6.1: lalao_jointheq_join_via_wallet consumes pending reservation or decrements availableSlots', () => {
  assert.ok(sql.includes(`SET "status" = 'consumed'`));
  assert.ok(sql.includes(`RAISE EXCEPTION 'NO_SLOTS_AVAILABLE'`));
});

test('Batch 6.1: redeemEggReward and claimReward ignore client-supplied cost and use atomic RPCs', async () => {
  let calledRpc = '';
  let rpcArgs: Record<string, unknown> = {};
  const mockAdmin = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      calledRpc = name;
      rpcArgs = args;
      return { data: null, error: { message: 'INSUFFICIENT_BALANCE' } };
    },
  };

  const r1 = await handleWalletRecoveryOperation({
    operation: 'redeemEggReward',
    payload: { rewardId: 'rw_1', cost: 0 },
    admin: mockAdmin,
    currentUser: { _id: 'u1', role: 'user' },
  });
  assert.equal(calledRpc, 'lalao_redeem_egg_reward');
  assert.equal('cost' in rpcArgs, false);
  assert.equal(r1?.status, 400);

  const r2 = await handleWalletRecoveryOperation({
    operation: 'claimReward',
    payload: { rewardId: 'rw_2', cost: 0 },
    admin: mockAdmin,
    currentUser: { _id: 'u1', role: 'user' },
  });
  assert.equal(calledRpc, 'lalao_claim_reward');
  assert.equal(r2?.status, 400);
});

test('Batch 6.1: failed DB writes return HTTP 500 instead of fabricated success', async () => {
  const failingAdmin = {
    from: () => ({
      insert: async () => ({ error: { message: 'db constraint failed' } }),
      update: () => ({ eq: async () => ({ error: { message: 'db write failed' } }) }),
      delete: () => ({ eq: () => ({ eq: async () => ({ error: { message: 'db delete failed' } }) }) }),
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { advertiserId: 'u1', ownerId: 'u1', status: 'active' } }),
        }),
      }),
    }),
  };

  const w1 = await handleWalletRecoveryOperation({
    operation: 'createCampaign',
    payload: { title: 'Test Ad', budget: 5000 },
    admin: failingAdmin,
    currentUser: { _id: 'u1', role: 'user' },
  });
  assert.equal(w1?.status, 500);

  const s1 = await handleSocialRecoveryOperation({
    operation: 'togglePauseCampaign',
    payload: { campaignId: 'c1' },
    admin: failingAdmin,
    currentUser: { _id: 'u1', role: 'user' },
  });
  assert.equal(s1?.status, 500);
});
