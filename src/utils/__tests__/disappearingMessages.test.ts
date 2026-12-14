import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY_MS,
  computeMessageExpiresAt,
  computeReadExpiry,
  isMessageExpired,
  addOneCalendarMonthUtc,
} from '../disappearingMessages';

test('A. Off setting never assigns an expiration and never expires', () => {
  const sentAt = Date.UTC(2026, 0, 15, 12, 0, 0);
  const exp = computeMessageExpiresAt('off', sentAt);
  assert.equal(exp, null);
  assert.equal(isMessageExpired(exp, sentAt + 365 * DAY_MS), false);
});

test('B. After read remains null before read and starts countdown only on first read', () => {
  const sentAt = Date.UTC(2026, 0, 15, 12, 0, 0);
  assert.equal(computeMessageExpiresAt('after_read', sentAt), null);

  const firstRead = sentAt + 2 * 60 * 60 * 1000;
  const exp = computeReadExpiry(null, firstRead, DAY_MS);
  assert.equal(exp, firstRead + DAY_MS);

  // Second read must NOT restart the countdown
  const secondRead = firstRead + 5 * 60 * 60 * 1000;
  assert.equal(computeReadExpiry(exp, secondRead, DAY_MS), exp);
});

test('C & D. 24 hours and 7 days calculate exact expiration timestamps', () => {
  const sentAt = Date.UTC(2026, 0, 15, 12, 0, 0);
  assert.equal(computeMessageExpiresAt('24_hours', sentAt), sentAt + DAY_MS);
  assert.equal(computeMessageExpiresAt('7_days', sentAt), sentAt + 7 * DAY_MS);
  assert.equal(isMessageExpired(sentAt + DAY_MS, sentAt + DAY_MS - 1), false);
  assert.equal(isMessageExpired(sentAt + DAY_MS, sentAt + DAY_MS), true);
});

test('E. 1 month handles calendar month boundaries accurately (Jan 31 -> Feb 28)', () => {
  const jan31 = Date.UTC(2026, 0, 31, 10, 30, 0);
  const feb28 = Date.UTC(2026, 1, 28, 10, 30, 0);
  assert.equal(addOneCalendarMonthUtc(jan31), feb28);
  assert.equal(computeMessageExpiresAt('1_month', jan31), feb28);
});
