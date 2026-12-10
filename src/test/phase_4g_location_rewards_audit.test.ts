import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('Phase 4G: LalaoContext DEFAULT_LOCATION does not hardcode Udu or fixed coordinates', () => {
  const src = fs.readFileSync('src/context/LalaoContext.tsx', 'utf8');
  const idx = src.indexOf('const DEFAULT_LOCATION');
  assert.ok(idx !== -1, 'DEFAULT_LOCATION must exist');
  const block = src.slice(idx, idx + 220);
  assert.equal(block.includes("'Udu'"), false, 'DEFAULT_LOCATION must not hardcode Udu');
  assert.equal(block.includes('5.8912'), false, 'DEFAULT_LOCATION must not hardcode fixed latitude');
  assert.ok(block.includes("name: ''"), 'DEFAULT_LOCATION should start unset');
});

test('Phase 4G: WalletModal always exposes Rewards navigation safely without fabricating points', () => {
  const src = fs.readFileSync('src/components/wallet/WalletModal.tsx', 'utf8');
  assert.ok(src.includes("onClick={() => navigateTo('rewards')}"), 'Rewards navigation button must be present');
  assert.ok(src.includes("typeof rewardBalance?.availablePoints === 'number'"), 'Points must only display when real numeric balance exists');
  assert.ok(src.includes(": 'Rewards'"), 'Fallback label must be Rewards, never fabricated 0 pts');
});

test('Phase 4G: Creator Hub is wired in both MobileDrawer and DesktopSidebar with responsive grids', () => {
  const mobileSrc = fs.readFileSync('src/components/navigation/MobileDrawer.tsx', 'utf8');
  const desktopSrc = fs.readFileSync('src/components/navigation/DesktopSidebar.tsx', 'utf8');
  const hubSrc = fs.readFileSync('src/components/creators/CreatorHubModal.tsx', 'utf8');
  assert.ok(mobileSrc.includes("setActiveTab('creator-hub')"), 'MobileDrawer must link to Creator Hub');
  assert.ok(desktopSrc.includes("setActiveTab('creator-hub')"), 'DesktopSidebar must link to Creator Hub');
  assert.ok(hubSrc.includes('overflow-x-hidden'), 'CreatorHubModal must prevent horizontal overflow on mobile');
});
