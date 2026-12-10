import test from 'node:test';
import assert from 'node:assert/strict';
import { WALLET_RECOVERY_OPERATIONS, handleWalletRecoveryOperation } from '../../supabase/functions/_shared/walletRecoveryHandlers.ts';
import { SOCIAL_RECOVERY_OPERATIONS, handleSocialRecoveryOperation } from '../../supabase/functions/_shared/socialRecoveryHandlers.ts';
import { handleJointheQHeartbeatOperation } from '../../supabase/functions/_shared/jointheqHeartbeatHandlers.ts';
import { handlePlumRoomyOperation } from '../../supabase/functions/_shared/plumRoomyHandlers.ts';

test('Batch 6: all 24 wallet recovery operations and 5 social recovery operations are registered', () => {
  assert.equal(WALLET_RECOVERY_OPERATIONS.length, 24);
  assert.equal(SOCIAL_RECOVERY_OPERATIONS.length, 5);
});

test('Batch 6: unauthenticated requests are rejected across wallet and social recovery handlers', async () => {
  const r1 = await handleWalletRecoveryOperation({ operation: 'createCampaign', payload: { title: 'Ad', budget: 1000 }, admin: {}, currentUser: null });
  assert.equal(r1?.status, 401);

  const r2 = await handleSocialRecoveryOperation({ operation: 'getCampaignById', payload: { campaignId: 'c1' }, admin: {}, currentUser: null });
  assert.equal(r2?.status, 401);
});

test('Batch 6: initializeBachsPayment enforces minimum ₦100 threshold', async () => {
  const res = await handleWalletRecoveryOperation({
    operation: 'initializeBachsPayment',
    payload: { amount: 50 },
    admin: {},
    currentUser: { _id: 'u1', role: 'user' },
  });
  assert.equal(res?.status, 400);
});

test('Batch 6: joinViaWallet maps INSUFFICIENT_BALANCE RPC error to 400 and supports idempotency', async () => {
  const mockAdmin = {
    rpc: async (_name: string, args: any) => {
      if (args.p_subscription_id === 'sub_poor') return { data: null, error: { message: 'INSUFFICIENT_BALANCE' } };
      return { data: { success: true, idempotent: true, reference: args.p_idempotency_key }, error: null };
    },
  };
  const poor = await handleJointheQHeartbeatOperation({
    operation: 'joinViaWallet',
    payload: { subscriptionId: 'sub_poor' },
    admin: mockAdmin,
    currentUser: { _id: 'u1', role: 'user' },
  });
  assert.equal(poor?.status, 400);

  const ok = await handleJointheQHeartbeatOperation({
    operation: 'joinViaWallet',
    payload: { subscriptionId: 'sub_ok', idempotencyKey: 'idem_123' },
    admin: mockAdmin,
    currentUser: { _id: 'u1', role: 'user' },
  });
  assert.equal(ok?.status, 200);
  const body = await ok?.json();
  assert.equal(body.reference, 'idem_123');
});

test('Batch 6: reserveSlot maps NO_SLOTS_AVAILABLE RPC error to 409', async () => {
  const mockAdmin = {
    rpc: async () => ({ data: null, error: { message: 'NO_SLOTS_AVAILABLE' } }),
  };
  const res = await handleJointheQHeartbeatOperation({
    operation: 'reserveSlot',
    payload: { subscriptionId: 'sub_full' },
    admin: mockAdmin,
    currentUser: { _id: 'u1', role: 'user' },
  });
  assert.equal(res?.status, 409);
});

test('Batch 6: mass-assignment attempt on createListing cannot overwrite ownerId or status', async () => {
  let inserted: Record<string, unknown> | null = null;
  const mockAdmin = {
    from: () => ({
      insert: async (row: Record<string, unknown>) => {
        inserted = row;
        return { error: null };
      },
    }),
  };
  const res = await handlePlumRoomyOperation({
    operation: 'createListing',
    payload: { title: 'Studio', price: 150000, ownerId: 'attacker_spoof', status: 'verified_by_client', role: 'superadmin' },
    admin: mockAdmin,
    currentUser: { _id: 'real_user', role: 'user' },
  });
  assert.equal(res?.status, 200);
  assert.equal(inserted?.['ownerId'], 'real_user');
  assert.equal(inserted?.['status'], 'active');
  assert.equal(inserted?.['role'], undefined);
});
