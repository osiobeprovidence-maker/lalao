import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CREATOR_TRIAL_DURATION_MS,
  getCreatorTrialEmailSchedule,
  getCreatorTrialExpiry,
  isValidTrialEmail,
} from "../../convex/lib/creatorTrial";

describe("Creator Premium free trial", () => {
  it("uses a 14-day term and schedules 7/3/1-day and expiry reminders", () => {
    const startedAt = Date.UTC(2026, 10, 12, 12);
    const expiresAt = getCreatorTrialExpiry(startedAt);

    assert.equal(CREATOR_TRIAL_DURATION_MS, 14 * 24 * 60 * 60 * 1000);
    assert.equal(expiresAt, startedAt + CREATOR_TRIAL_DURATION_MS);
    assert.deepEqual(getCreatorTrialEmailSchedule(expiresAt), [
      { kind: "sevenDays", scheduledAt: expiresAt - 7 * 24 * 60 * 60 * 1000 },
      { kind: "threeDays", scheduledAt: expiresAt - 3 * 24 * 60 * 60 * 1000 },
      { kind: "oneDay", scheduledAt: expiresAt - 24 * 60 * 60 * 1000 },
      { kind: "expired", scheduledAt: expiresAt },
    ]);
  });

  it("only sends trial reminders to verified, syntactically valid email addresses", () => {
    assert.equal(isValidTrialEmail("creator@example.com", true), true);
    assert.equal(isValidTrialEmail("creator@example.com", false), false);
    assert.equal(isValidTrialEmail(undefined, true), false);
    assert.equal(isValidTrialEmail("not-an-email", true), false);
  });
});
