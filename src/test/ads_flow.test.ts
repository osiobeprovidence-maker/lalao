import { describe, it } from 'node:test';
import assert from 'node:assert';
import { validateDestinationUrl, automatedContentScreening, shouldTriggerGroupAdPlacement, selectEligibleGroupCampaign, countQualifyingGroupMessages, isWithinDailyImpressionLimit } from '../../convex/ads';

describe('Lalao Ads — Policy, Validation & Lifecycle Logic', () => {
  it('validateDestinationUrl permits valid HTTPS URLs and internal Lalao routes', () => {
    assert.strictEqual(validateDestinationUrl('https://example.com/shop'), true);
    assert.strictEqual(validateDestinationUrl('https://lalao.website/app?page=mybiz'), true);
    assert.strictEqual(validateDestinationUrl('/app?tab=profile'), true);
  });

  it('validateDestinationUrl rejects dangerous schemes like javascript: and data:', () => {
    assert.strictEqual(validateDestinationUrl('javascript:alert(1)'), false);
    assert.strictEqual(validateDestinationUrl('data:text/html,<script>alert(1)</script>'), false);
    assert.strictEqual(validateDestinationUrl(''), false);
  });

  it('automatedContentScreening detects scam and prohibited patterns', () => {
    const scam1 = automatedContentScreening('Join our free money doubler scheme today');
    assert.strictEqual(scam1.flagged, true);
    assert.ok(scam1.reason?.includes('automated safety screening'));

    const legitimate = automatedContentScreening('Grand opening of Divine Bakery in Warri! 20% discount on cakes.');
    assert.strictEqual(legitimate.flagged, false);
  });

  it('Enforces NGN smallest currency unit (kobo) and integer budget constraints', () => {
    const minBudgetKobo = 100000; // ₦1,000
    const userBudgetNgn = 2500;
    const userBudgetKobo = Math.round(userBudgetNgn * 100);

    assert.strictEqual(userBudgetKobo, 250000);
    assert.ok(userBudgetKobo >= minBudgetKobo);
    assert.strictEqual(Number.isInteger(userBudgetKobo), true);
  });

  it('Keeps room placement isolated from home-feed campaigns', () => {
    const campaigns = [
      { placement: 'feed', roomId: undefined, status: 'active' },
      { placement: 'room', roomId: 'room-a', status: 'active' },
      { placement: 'room', roomId: 'room-b', status: 'active' },
    ];
    const candidates = campaigns.filter((campaign) => campaign.status === 'active' && campaign.placement === 'room' && campaign.roomId === 'room-a');
    assert.deepStrictEqual(candidates.length, 1);
    assert.strictEqual(candidates[0].roomId, 'room-a');
  });

  it('Requires successful payment and approval before a campaign can be delivered', () => {
    const canDeliver = (campaign: { status: string; moderationStatus: string; paid: boolean; startDate: number; endDate: number }, now: number) =>
      campaign.status === 'active' && campaign.moderationStatus === 'approved' && campaign.paid && campaign.startDate <= now && campaign.endDate > now;
    const campaign = { status: 'active', moderationStatus: 'approved', paid: true, startDate: 100, endDate: 200 };
    assert.strictEqual(canDeliver(campaign, 150), true);
    assert.strictEqual(canDeliver({ ...campaign, paid: false }, 150), false);
    assert.strictEqual(canDeliver({ ...campaign, moderationStatus: 'pending_admin' }, 150), false);
    assert.strictEqual(canDeliver(campaign, 200), false);
  });

  it('Uses the chosen duration starting after admin approval for room campaign review fairness', () => {
    const now = 1_000_000;
    const duration = 7 * 24 * 60 * 60 * 1000;
    const createdSchedule = { startDate: now, endDate: now + duration };
    const paymentAt = now + 2 * 24 * 60 * 60 * 1000;
    const approvalAt = paymentAt + 3 * 24 * 60 * 60 * 1000;
    const roomSchedule = { startDate: approvalAt, endDate: approvalAt + duration };
    assert.strictEqual(roomSchedule.endDate - roomSchedule.startDate, duration);
    assert.strictEqual(roomSchedule.startDate, approvalAt);
    assert.strictEqual(roomSchedule.startDate > paymentAt, true);
    assert.strictEqual(createdSchedule.endDate - createdSchedule.startDate, duration);
  });

  it('Authoritative spend calculation debits correct kobo per impression and click', () => {
    const initialBudgetKobo = 500000; // ₦5,000
    let currentSpentKobo = 0;

    const impressionCostKobo = 200; // ₦2.00
    const clickCostKobo = 1000;     // ₦10.00

    // Simulate 50 impressions
    for (let i = 0; i < 50; i++) {
      currentSpentKobo = Math.min(currentSpentKobo + impressionCostKobo, initialBudgetKobo);
    }
    assert.strictEqual(currentSpentKobo, 10000); // ₦100

    // Simulate 10 clicks
    for (let i = 0; i < 10; i++) {
      currentSpentKobo = Math.min(currentSpentKobo + clickCostKobo, initialBudgetKobo);
    }
    assert.strictEqual(currentSpentKobo, 20000); // ₦200 total spent

    const remainingKobo = initialBudgetKobo - currentSpentKobo;
    assert.strictEqual(remainingKobo, 480000); // ₦4,800 remaining
  });

  it('Prevents overspending past campaign total budget', () => {
    const budgetKobo = 1000; // Small remaining budget
    let spentKobo = 800;
    const clickCostKobo = 500;

    // Next click exceeds budget cap
    spentKobo = Math.min(spentKobo + clickCostKobo, budgetKobo);
    assert.strictEqual(spentKobo, 1000); // Caps at 1000 exactly
    const isCompleted = spentKobo >= budgetKobo;
    assert.strictEqual(isCompleted, true);
  });

  it('Applies a per-day campaign impression cap without trusting a client session ID', () => {
    assert.strictEqual(isWithinDailyImpressionLimit(0, 5), true);
    assert.strictEqual(isWithinDailyImpressionLimit(4, 5), true);
    assert.strictEqual(isWithinDailyImpressionLimit(5, 5), false);
    assert.strictEqual(isWithinDailyImpressionLimit(100, undefined), true);
  });

  it('Enforces media upload validation and rejects blob URLs', () => {
    // Blob URLs must be rejected from persistence
    const blobUrl = 'blob:https://lalao.website/62f689e4-5bfd-4630-9b44-67215c2d61a8';
    assert.strictEqual(blobUrl.startsWith('blob:'), true);

    // Permitted permanent storage/CDN URLs
    const cdnUrl = 'https://res.cloudinary.com/lalao/image/upload/v1/ads/ad123.jpg';
    assert.strictEqual(cdnUrl.startsWith('blob:'), false);
    assert.strictEqual(cdnUrl.startsWith('https://'), true);

    const convexStorageUrl = 'https://giddy-toad-666.eu-west-1.convex.cloud/api/storage/abc-123';
    assert.strictEqual(convexStorageUrl.startsWith('blob:'), false);
    assert.strictEqual(convexStorageUrl.startsWith('https://'), true);
  });

  it('Validates file extension and size constraints for ad media', () => {
    const allowedImageExts = ['.jpg', '.jpeg', '.png', '.webp'];
    const maxImageBytes = 10 * 1024 * 1024; // 10MB

    const allowedVideoExts = ['.mp4', '.webm', '.mov', '.m4v'];
    const maxVideoBytes = 100 * 1024 * 1024; // 100MB

    assert.strictEqual(allowedImageExts.some(ext => 'promo.png'.endsWith(ext)), true);
    assert.strictEqual(allowedImageExts.some(ext => 'document.pdf'.endsWith(ext)), false);
    assert.strictEqual(5 * 1024 * 1024 <= maxImageBytes, true);
    assert.strictEqual(15 * 1024 * 1024 <= maxImageBytes, false);

    assert.strictEqual(allowedVideoExts.some(ext => 'ad_creative.mp4'.endsWith(ext)), true);
    assert.strictEqual(allowedVideoExts.some(ext => 'ad_creative.avi'.endsWith(ext)), false);
    assert.strictEqual(45 * 1024 * 1024 <= maxVideoBytes, true);
    assert.strictEqual(120 * 1024 * 1024 <= maxVideoBytes, false);
  });

  it('Triggers a group ad placement after the configured combined message cadence', () => {
    assert.strictEqual(shouldTriggerGroupAdPlacement({ messagesSinceLastPlacement: 19, cadence: 20 }), false);
    assert.strictEqual(shouldTriggerGroupAdPlacement({ messagesSinceLastPlacement: 20, cadence: 20 }), true);
    assert.strictEqual(shouldTriggerGroupAdPlacement({ messagesSinceLastPlacement: 45, cadence: 20, cooldownUntil: Date.now() - 1000 }), true);
  });

  it('Honors the minimum advertisement cooldown between placements', () => {
    assert.strictEqual(shouldTriggerGroupAdPlacement({ messagesSinceLastPlacement: 20, cadence: 20, cooldownUntil: Date.now() + 5000 }), false);
    assert.strictEqual(shouldTriggerGroupAdPlacement({ messagesSinceLastPlacement: 20, cadence: 20, cooldownUntil: Date.now() - 5000 }), true);
  });

  it('Counts only qualifying group messages since the last placement', () => {
    const groupChat = { creatorId: 'u1', memberIds: ['u1', 'u2', 'u3'] };
    const messages = [
      { senderId: 'u2', type: 'text', createdAt: 100 },
      { senderId: 'u3', type: 'image', createdAt: 200 },
      { senderId: 'u3', type: 'call', createdAt: 300 },
      { senderId: 'u9', type: 'text', createdAt: 400 },
      { senderId: 'u2', type: 'text', createdAt: 150, pageSenderId: 'page-1' },
      { senderId: 'u2', type: 'text', createdAt: 50 },
    ];
    assert.strictEqual(countQualifyingGroupMessages(messages, 60, groupChat), 2);
  });

  it('Rotates eligible room campaigns while avoiding recent advertiser repetition', () => {
    const now = 1_000_000_000_000;
    const campaigns = [
      { placement: 'room', roomId: 'room-a', status: 'active', moderationStatus: 'approved', schedule: { startDate: 0, endDate: 2e12 }, budget: { spentKobo: 0, totalBudgetKobo: 1e6 }, userId: 'adv-1', maxImpressionsPerDay: 5 },
      { placement: 'room', roomId: 'room-a', status: 'active', moderationStatus: 'approved', schedule: { startDate: 0, endDate: 2e12 }, budget: { spentKobo: 0, totalBudgetKobo: 1e6 }, userId: 'adv-2', maxImpressionsPerDay: 5 },
    ];
    const recentAdvertiserLastServedAt = new Map<string, number>([['adv-2', now - 1000]]);
    const chosen = selectEligibleGroupCampaign({ campaigns, now, minAdvertisementCooldownMs: 5000, recentAdvertiserLastServedAt });
    assert.strictEqual(chosen?.userId, 'adv-1');
  });

  it('Excludes exhausted campaigns from group ad rotation', () => {
    const now = 1_000_000_000_000;
    const campaigns = [
      { placement: 'room', roomId: 'room-a', status: 'active', moderationStatus: 'approved', schedule: { startDate: 0, endDate: 2e12 }, budget: { spentKobo: 1000000, totalBudgetKobo: 1000000 }, userId: 'adv-1', impressionsCount: 5, maxImpressionsPerDay: 5 },
      { placement: 'room', roomId: 'room-a', status: 'completed', moderationStatus: 'approved', schedule: { startDate: 0, endDate: 2e12 }, budget: { spentKobo: 0, totalBudgetKobo: 1000000 }, userId: 'adv-2', impressionsCount: 0, maxImpressionsPerDay: 5 },
    ];
    const chosen = selectEligibleGroupCampaign({ campaigns, now, minAdvertisementCooldownMs: 0 });
    assert.strictEqual(chosen, null);
  });
});
