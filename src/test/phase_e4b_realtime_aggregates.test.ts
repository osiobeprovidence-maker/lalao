import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { handleAdminUserOperation } from '../../supabase/functions/_shared/adminUserHandlers.ts';
import { handleAdminWalletOperation } from '../../supabase/functions/_shared/adminWalletHandlers.ts';

const adminUser = { _id: 'adm_1', role: 'admin' };
const regularUser = { _id: 'usr_1', role: 'user' };

test('E4B Admin Aggregates: computes real counts using confirmed schema columns; Egg overview explicitly blocked (501)', async () => {
  const mockAdmin = {
    from: (table: string) => ({
      select: (_cols: string, opts?: any) => {
        if (opts?.head) {
          return {
            count: table === 'subscriptionMemberships' ? 12 : table === 'walletTransactions' ? 14 : table === 'rewardRedemptions' ? 5 : 6,
            error: null,
            eq: () => ({
              count: table === 'subscriptionMemberships' ? 9 : 2,
              error: null,
            }),
          };
        }
        if (table === 'pages') {
          return {
            eq: () => Promise.resolve({ data: [{ _id: 'p1' }, { _id: 'p2' }], error: null }),
          };
        }
        if (table === 'communitySuggestions') {
          return Promise.resolve({ data: [{ status: 'pending' }, { status: 'under_review' }, { status: 'approved' }], error: null });
        }
        if (table === 'pageFollowers') {
          return Promise.resolve({ data: [{ pageId: 'p1' }, { pageId: 'p2' }, { pageId: 'other_page' }], error: null });
        }
        return {
          eq: () => ({ limit: async () => ({ data: [{ amount: 1500 }, { amount: 2500 }], error: null }) }),
          limit: async () => ({ data: [], error: null }),
        };
      },
    }),
  };

  const r1 = await handleAdminUserOperation({ operation: 'getCommunityDashboardStats', payload: {}, admin: mockAdmin, currentUser: adminUser });
  assert.deepEqual(await r1?.json(), { totalCommunities: 2, activeCommunities: 2, totalMembers: 2, pendingSuggestions: 2 });

  const r2 = await handleAdminUserOperation({ operation: 'getSubscriptionsOverview', payload: {}, admin: mockAdmin, currentUser: adminUser });
  assert.deepEqual(await r2?.json(), { totalSubscriptions: 12, activeSubscriptions: 9 });

  const r3 = await handleAdminUserOperation({ operation: 'getTransactionsOverview', payload: {}, admin: mockAdmin, currentUser: adminUser });
  assert.deepEqual(await r3?.json(), { totalTransactions: 14, totalVolume: 4000 });

  const r4 = await handleAdminWalletOperation({ operation: 'getRewardAnalytics', payload: {}, admin: mockAdmin, currentUser: adminUser });
  assert.deepEqual(await r4?.json(), { totalRedemptions: 5, pendingRedemptions: 2 });

  const r5 = await handleAdminWalletOperation({ operation: 'getEggAdminOverview', payload: {}, admin: mockAdmin, currentUser: adminUser });
  assert.equal(r5?.status, 501);

  const r6 = await handleAdminWalletOperation({ operation: 'getJointheQAdminOverview', payload: {}, admin: mockAdmin, currentUser: adminUser });
  assert.deepEqual(await r6?.json(), { totalListings: 6, totalMemberships: 12 });
});

test('E4B Admin Aggregates: rejects non-admin users with 403 and propagates DB errors as 500', async () => {
  const denied = await handleAdminUserOperation({ operation: 'getCommunityDashboardStats', payload: {}, admin: {}, currentUser: regularUser });
  assert.equal(denied?.status, 403);

  const failingAdmin = {
    from: () => ({
      select: () => ({
        count: null,
        error: { message: 'db down' },
        eq: () => ({ count: null, error: { message: 'db down' }, limit: async () => ({ data: null, error: { message: 'db down' } }) }),
        limit: async () => ({ data: null, error: { message: 'db down' } }),
      }),
    }),
  };
  const errRes = await handleAdminWalletOperation({ operation: 'getRewardAnalytics', payload: {}, admin: failingAdmin, currentUser: adminUser });
  assert.equal(errRes?.status, 500);
});

test('E4B Live Rooms Realtime: publication migration only includes confirmed tables (groupChats, groupMembers, messages)', () => {
  const sql = fs.readFileSync('supabase/migrations/20261203000000_live_rooms_realtime_publication.sql', 'utf8');
  for (const t of ['groupChats', 'groupMembers', 'messages']) {
    assert.ok(sql.includes(`'${t}'`), `Missing realtime publication for ${t}`);
  }
  assert.equal(sql.includes("'roomTopics'"), false);
  assert.equal(sql.includes("'stories'"), false);
});
