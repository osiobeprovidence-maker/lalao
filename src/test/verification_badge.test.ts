import { test } from 'node:test';
import assert from 'node:assert';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getActiveSubscriptionTier, normalizeTier, VerificationBadge } from '../components/common/VerificationBadge';
import { UserIdentity } from '../components/common/UserIdentity';
import { projectPublicUserProfile } from '../../supabase/functions/_shared/publicUserProfile.ts';

function resolveUserVerification(user: Record<string, unknown>) {
  const projected = projectPublicUserProfile({ _id: 'u', name: 'U', username: 'u', ...user });
  return {
    isVerified: Boolean(projected?.isVerified),
    verificationTier: (projected?.verificationTier ?? 'none') as 'none' | 'verified' | 'priority' | 'creator',
  };
}

test('normalizeTier correctly parses and normalizes verification tiers', () => {
  assert.strictEqual(normalizeTier('creator_premium'), 'creator');
  assert.strictEqual(normalizeTier('Tier 5 — Creator Premium'), 'none');
  assert.strictEqual(normalizeTier('tier_5'), 'creator');
  assert.strictEqual(normalizeTier('tier 5'), 'creator');
  assert.strictEqual(normalizeTier('creator'), 'creator');
  assert.strictEqual(normalizeTier('priority'), 'priority');
  assert.strictEqual(normalizeTier('tier_4'), 'priority');
  assert.strictEqual(normalizeTier('tier_3'), 'verified');
  assert.strictEqual(normalizeTier('verified'), 'verified');
  assert.strictEqual(normalizeTier('none'), 'none');
  assert.strictEqual(normalizeTier(undefined), 'none');
  assert.strictEqual(normalizeTier(null), 'none');
});

test('server-confirmed active premium users receive a badge beside their display name', () => {
  const expiresAt = Date.now() + 60_000;
  const activeUser = {
    name: 'Providence Osiobe',
    username: 'providence',
    isVerified: true,
    verificationTier: 'creator' as const,
    verificationStatus: 'active' as const,
    verificationExpiresAt: expiresAt,
  };
  const markup = renderToStaticMarkup(React.createElement(UserIdentity, { user: activeUser, badgeSize: 'xs' }));
  assert.match(markup, /Providence Osiobe/);
  assert.match(markup, /aria-label="Verified account \(Creator Premium\)"/);
  assert.match(markup, /shrink-0/);
  assert.match(markup, /truncate/);
  assert.strictEqual((markup.match(/aria-label="Verified account(?: \(Creator Premium\))?"/g) || []).length, 1);
  assert.strictEqual(getActiveSubscriptionTier(activeUser), 'creator');
});

test('unverified or client-only premium flags do not display a badge', () => {
  const clientFlagsOnly = {
    name: 'Unverified User',
    verificationTier: 'creator' as const,
    hasActiveSubscription: true,
  };
  const markup = renderToStaticMarkup(React.createElement(UserIdentity, { user: clientFlagsOnly }));
  assert.doesNotMatch(markup, /Verified account/);
  assert.strictEqual(getActiveSubscriptionTier(clientFlagsOnly), 'none');
  assert.strictEqual(getActiveSubscriptionTier({ isVerified: true }), 'none');
});

test('active status is sufficient when isVerified is omitted, but explicit false rejects it', () => {
  const active = {
    verificationTier: 'priority' as const,
    verificationStatus: 'active' as const,
  };
  const explicitlyUnverified = { ...active, isVerified: false };

  assert.strictEqual(getActiveSubscriptionTier(active), 'priority');
  assert.strictEqual(getActiveSubscriptionTier(explicitlyUnverified), 'none');
  assert.match(
    renderToStaticMarkup(React.createElement(VerificationBadge, { user: active })),
    /Verified account \(Priority\)/,
  );
  assert.doesNotMatch(
    renderToStaticMarkup(React.createElement(VerificationBadge, { user: explicitlyUnverified })),
    /Verified account/,
  );
});

test('active subscription badges honor expiry and explicit unverified state', () => {
  const future = Date.now() + 60_000;
  const active = {
    subscription: { tier: 'creator' as const, status: 'active' as const, nextBillingDate: future },
  };
  const missingExpiry = {
    subscription: { tier: 'priority' as const, status: 'active' as const },
  };
  const expired = {
    subscription: { tier: 'creator' as const, status: 'active' as const, nextBillingDate: Date.now() - 1 },
  };
  const explicitlyUnverified = { ...active, isVerified: false };

  assert.equal(getActiveSubscriptionTier(active), 'creator');
  assert.equal(getActiveSubscriptionTier(missingExpiry), 'priority');
  assert.equal(getActiveSubscriptionTier(expired), 'none');
  assert.equal(getActiveSubscriptionTier(explicitlyUnverified), 'none');
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(VerificationBadge, { user: expired })), /Verified account/);
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(VerificationBadge, { user: explicitlyUnverified })), /Verified account/);
});

test('badge previews render a requested tier without treating it as a user entitlement', () => {
  assert.doesNotMatch(
    renderToStaticMarkup(React.createElement(VerificationBadge, { tier: 'creator' })),
    /Verified account/,
  );
  assert.match(
    renderToStaticMarkup(React.createElement(VerificationBadge, { tier: 'creator', preview: true })),
    /Verified account \(Creator Premium\)/,
  );
});

test('historical posts use the author current verification status', () => {
  const activeAuthor = {
    name: 'Verified User',
    username: 'verifieduser',
    ...resolveUserVerification({
      verificationTier: 'priority',
      verificationStatus: 'active',
      verificationExpiresAt: Date.now() + 60_000,
    }),
  };
  const expiredAuthor = {
    name: 'Formerly Verified User',
    username: 'formeruser',
    ...resolveUserVerification({
      verificationTier: 'priority',
      verificationStatus: 'active',
      verificationExpiresAt: Date.now() - 60_000,
    }),
  };
  const historicalPost = {
    createdAt: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString(),
    author: activeAuthor,
  };

  assert.ok(Date.parse(historicalPost.createdAt) < Date.now());
  assert.match(renderToStaticMarkup(React.createElement(VerificationBadge, { user: historicalPost.author })), /Verified account/);
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(VerificationBadge, { user: expiredAuthor })), /Verified account/);
  assert.doesNotMatch(
    renderToStaticMarkup(React.createElement(VerificationBadge, { user: { verificationTier: 'priority' } })),
    /Verified account/
  );
});

test('expired and cancelled subscriptions lose verification; renewed active subscriptions restore it', () => {
  const expiredUser = {
    isVerified: true,
    verificationTier: 'creator' as const,
    verificationStatus: 'active' as const,
    verificationExpiresAt: Date.now() - 5000,
  };
  const cancelledUser = {
    isVerified: true,
    verificationTier: 'creator' as const,
    verificationStatus: 'cancelled' as const,
  };
  const renewedUser = {
    isVerified: true,
    verificationTier: 'creator' as const,
    verificationStatus: 'active' as const,
    verificationExpiresAt: Date.now() + 60_000,
  };

  assert.strictEqual(getActiveSubscriptionTier(expiredUser), 'none');
  assert.strictEqual(getActiveSubscriptionTier(cancelledUser), 'none');
  assert.strictEqual(getActiveSubscriptionTier(renewedUser), 'creator');
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(VerificationBadge, { user: expiredUser })), /Verified account/);
  assert.match(renderToStaticMarkup(React.createElement(VerificationBadge, { user: renewedUser })), /Verified account/);
});

test('backend verification projection rejects inactive and expired entitlements', () => {
  const expiresAt = Date.now() + 60_000;
  const activeProfile = projectPublicUserProfile({
    _id: 'u1',
    name: 'Creator',
    username: 'creator',
    verificationTier: 'creator',
    verificationStatus: 'active',
    verificationExpiresAt: expiresAt,
  });
  assert.deepStrictEqual(
    { isVerified: activeProfile?.isVerified, verificationTier: activeProfile?.verificationTier },
    { isVerified: true, verificationTier: 'creator' },
    'public verification projections keep expiry internal while calculating active status'
  );
  assert.strictEqual(activeProfile?.verificationExpiresAt, undefined, 'public projection must not expose verificationExpiresAt');

  const cancelledProfile = projectPublicUserProfile({
    _id: 'u2',
    name: 'Cancelled',
    username: 'cancelled',
    verificationTier: 'creator',
    verificationStatus: 'cancelled',
  });
  assert.deepStrictEqual(
    { isVerified: cancelledProfile?.isVerified, verificationTier: cancelledProfile?.verificationTier },
    { isVerified: false, verificationTier: 'none' }
  );

  const expiredProfile = projectPublicUserProfile({
    _id: 'u3',
    name: 'Expired',
    username: 'expired',
    verificationTier: 'priority',
    verificationStatus: 'active',
    verificationExpiresAt: Date.now() - 1,
  });
  assert.deepStrictEqual(
    { isVerified: expiredProfile?.isVerified, verificationTier: expiredProfile?.verificationTier },
    { isVerified: false, verificationTier: 'none' }
  );
});
