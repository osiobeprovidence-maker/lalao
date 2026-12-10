import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('Phase 4F-4: WalletModal guards rewardBalance.availablePoints and internalBalance before toLocaleString()', () => {
  const src = fs.readFileSync('src/components/wallet/WalletModal.tsx', 'utf8');
  assert.ok(src.includes("typeof rewardBalance?.availablePoints === 'number'"), 'Must guard rewardBalance.availablePoints');
  assert.ok(src.includes("typeof internalBalance === 'number' && Number.isFinite(internalBalance)"), 'Must guard internalBalance');
});

test('Phase 4F-4: app-search and app-social never select nonexistent users.avatar or users.location columns', () => {
  const searchSrc = fs.readFileSync('supabase/functions/app-search/index.ts', 'utf8');
  assert.equal(searchSrc.includes('avatarUrl,avatar'), false, 'app-search must not select nonexistent users.avatar');

  const socialSrc = fs.readFileSync('supabase/functions/app-social/index.ts', 'utf8');
  assert.equal(socialSrc.includes("'avatarUrl', 'avatar'"), false, 'app-social feedUserSelect must not select nonexistent users.avatar');
  assert.equal(socialSrc.includes("'locationName', 'location'"), false, 'app-social feedUserSelect must not select nonexistent users.location');
  assert.equal(socialSrc.includes('avatarUrl,avatar'), false, 'app-social extraUsers must not select nonexistent users.avatar');
});
