import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { handleAdminUserOperation } from '../../supabase/functions/_shared/adminUserHandlers.ts';
import { handleAdminWalletOperation } from '../../supabase/functions/_shared/adminWalletHandlers.ts';

const adminUser = { _id: 'adm_1', role: 'admin' };

test('Admin Communities: queries pages (type=community), pageFollowers, and communitySuggestions — never groupChats', async () => {
  const queriedTables: string[] = [];
  const mockAdmin = {
    from: (table: string) => {
      queriedTables.push(table);
      return {
        select: () => {
          if (table === 'pages') {
            return {
              eq: (col: string, val: string) => {
                assert.equal(col, 'type');
                assert.equal(val, 'community');
                return {
                  order: () => ({
                    limit: async () => ({
                      data: [
                        { _id: 'c1', name: 'Lagos Tech', username: 'lagostech', description: 'Tech hub', avatar: null, followersCount: 2, createdAt: 1000 },
                        { _id: 'c2', name: 'Abuja Art', username: 'abujaart', description: 'Art hub', avatar: null, followersCount: 0, createdAt: 2000 },
                      ],
                      error: null,
                    }),
                  }),
                  then: (resolve: any) => resolve({ data: [{ _id: 'c1' }, { _id: 'c2' }], error: null }),
                };
              },
            };
          }
          if (table === 'pageFollowers') {
            return Promise.resolve({
              data: [{ pageId: 'c1' }, { pageId: 'c1' }, { pageId: 'non_community_page' }],
              error: null,
            });
          }
          if (table === 'communitySuggestions') {
            return Promise.resolve({
              data: [
                { status: 'pending' },
                { status: 'under_review' },
                { status: 'approved' },
                { status: 'rejected' },
              ],
              error: null,
            });
          }
          throw new Error(`Unexpected table queried: ${table}`);
        },
      };
    },
  };

  const statsRes = await handleAdminUserOperation({
    operation: 'getCommunityDashboardStats',
    payload: {},
    admin: mockAdmin,
    currentUser: adminUser,
  });
  assert.equal(statsRes?.status, 200);
  assert.deepEqual(await statsRes?.json(), {
    totalCommunities: 2,
    activeCommunities: 2,
    totalMembers: 2,
    pendingSuggestions: 2,
  });
  assert.equal(queriedTables.includes('groupChats'), false);

  const listRes = await handleAdminUserOperation({
    operation: 'listCommunities',
    payload: {},
    admin: mockAdmin,
    currentUser: adminUser,
  });
  assert.equal(listRes?.status, 200);
  const list = await listRes?.json();
  assert.equal(list.length, 2);
  assert.equal(list[0].handle, 'lagostech');
  assert.equal(list[0].memberCount, 2);
  assert.equal(list[1].memberCount, 0);
  assert.equal(queriedTables.includes('groupChats'), false);
});

test('Admin Communities: handles empty tables cleanly without fabricating counts', async () => {
  const emptyAdmin = {
    from: (table: string) => ({
      select: () => {
        if (table === 'pages') return { eq: async () => ({ data: [], error: null }) };
        return Promise.resolve({ data: [], error: null });
      },
    }),
  };
  const res = await handleAdminUserOperation({
    operation: 'getCommunityDashboardStats',
    payload: {},
    admin: emptyAdmin,
    currentUser: adminUser,
  });
  assert.equal(res?.status, 200);
  assert.deepEqual(await res?.json(), {
    totalCommunities: 0,
    activeCommunities: 0,
    totalMembers: 0,
    pendingSuggestions: 0,
  });
});

test('Egg Admin: backend returns HTTP 501 and UI renders unavailable state (not zero-valued metrics) and distinguishes ordinary errors', async () => {
  const res = await handleAdminWalletOperation({
    operation: 'getEggAdminOverview',
    payload: {},
    admin: {},
    currentUser: adminUser,
  });
  assert.equal(res?.status, 501);
  const body = await res?.json();
  assert.ok(String(body.error).includes('eggUserAccounts'));

  const uiSource = fs.readFileSync('src/pages/admin/AdminEggRewardsSection.tsx', 'utf8');
  assert.ok(uiSource.includes('useBackendQueryWithStatus'), 'Must use status-aware hook');
  assert.ok(uiSource.includes('eggAdminStatus === 501'), 'Must explicitly branch on HTTP 501');
  assert.ok(uiSource.includes('data-testid="egg-admin-unavailable"'), 'Must render dedicated unavailable state');
  assert.ok(uiSource.includes('data-testid="egg-admin-error"'), 'Must distinguish ordinary errors from 501');
  assert.equal(uiSource.includes('overview?.totalUsers ?? 0'), false, 'Must not fall back to zero-valued metrics when unavailable');
});
