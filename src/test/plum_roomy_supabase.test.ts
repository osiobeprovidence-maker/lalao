import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessPlumPrivatePhotos,
  canManageRoomyListing,
  canUpdateRoomyInspectionStatus,
  evaluatePlumEligibility,
  validatePlumReportInput,
  validateRoomyListingInput,
} from '../../supabase/functions/_shared/plumRoomyPolicy.ts';
import { PLUM_OPERATIONS, ROOMY_OPERATIONS } from '../../supabase/functions/_shared/plumRoomyHandlers.ts';

test('Plum: eligibility requires authentication, non-suspended account, and 18+ age confirmation', () => {
  assert.equal(evaluatePlumEligibility(null).eligible, false);
  assert.equal(evaluatePlumEligibility({ _id: 'u1', plumAgeConfirmed: false }).eligible, false);
  assert.equal(evaluatePlumEligibility({ _id: 'u1', plumAgeConfirmed: true, isSuspended: true }).eligible, false);
  assert.equal(evaluatePlumEligibility({ _id: 'u1', plumAgeConfirmed: true }).eligible, true);
});

test('Plum: private photos require owner identity or explicit grant', () => {
  assert.equal(canAccessPlumPrivatePhotos({ viewerId: 'u1', profileOwnerId: 'u1', hasExplicitGrant: false }), true);
  assert.equal(canAccessPlumPrivatePhotos({ viewerId: 'u2', profileOwnerId: 'u1', hasExplicitGrant: false }), false);
  assert.equal(canAccessPlumPrivatePhotos({ viewerId: 'u2', profileOwnerId: 'u1', hasExplicitGrant: true }), true);
});

test('Plum: report validation requires targetUserId and non-empty bounded reason', () => {
  assert.equal(validatePlumReportInput('', 'spam').ok, false);
  assert.equal(validatePlumReportInput('u2', '   ').ok, false);
  assert.equal(validatePlumReportInput('u2', 'harassment').ok, true);
});

test('Roomy: listing validation and ownership checks', () => {
  assert.equal(validateRoomyListingInput({ title: '', price: 100 }).ok, false);
  assert.equal(validateRoomyListingInput({ title: '2BR Flat', price: -10 }).ok, false);
  assert.equal(validateRoomyListingInput({ title: '2BR Flat', price: 250000 }).ok, true);
  assert.equal(canManageRoomyListing('u1', 'u1'), true);
  assert.equal(canManageRoomyListing('u2', 'u1', 'user'), false);
  assert.equal(canManageRoomyListing('u2', 'u1', 'admin'), true);
});

test('Roomy: inspection status updates enforce owner vs requester permissions', () => {
  assert.equal(canUpdateRoomyInspectionStatus({ actorId: 'owner1', requesterId: 'req1', listingOwnerId: 'owner1', nextStatus: 'approved' }).ok, true);
  assert.equal(canUpdateRoomyInspectionStatus({ actorId: 'req1', requesterId: 'req1', listingOwnerId: 'owner1', nextStatus: 'cancelled' }).ok, true);
  assert.equal(canUpdateRoomyInspectionStatus({ actorId: 'req1', requesterId: 'req1', listingOwnerId: 'owner1', nextStatus: 'approved' }).ok, false);
  assert.equal(canUpdateRoomyInspectionStatus({ actorId: 'stranger', requesterId: 'req1', listingOwnerId: 'owner1', nextStatus: 'cancelled' }).ok, false);
});

test('Plum & Roomy operation registries are complete', () => {
  assert.equal(PLUM_OPERATIONS.length, 12);
  assert.equal(ROOMY_OPERATIONS.length, 11);
});
