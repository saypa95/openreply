import { describe, expect, it } from "vitest";

import {
  activationCutoff,
  effectiveCommentCutoffMs,
  newCampaignCutoff,
  NEW_CAMPAIGN_BACKFILL_HOURS,
} from "../lib/automation-activation";
import {
  dmLegSettled,
  isRetryableSendError,
  sweepMayEnqueue,
} from "../lib/queue/dm-retry";
import {
  MetaApiError,
  RateLimitError,
  TokenExpiredError,
} from "../lib/meta/client";

const NOW = new Date("2026-09-15T12:00:00.000Z");

describe("campaign activation window", () => {
  it("lets a new campaign reach back over the backfill window", () => {
    const cutoff = newCampaignCutoff(NOW);
    expect(NOW.getTime() - cutoff.getTime()).toBe(
      NEW_CAMPAIGN_BACKFILL_HOURS * 60 * 60 * 1000
    );
  });

  it("starts a re-enabled campaign from the moment it was switched on", () => {
    expect(
      activationCutoff({
        wasActive: false,
        willBeActive: true,
        hasRunBefore: true,
        now: NOW,
      })
    ).toEqual(NOW);
  });

  it("keeps the creation window for a campaign that never ran", () => {
    expect(
      activationCutoff({
        wasActive: false,
        willBeActive: true,
        hasRunBefore: false,
        now: NOW,
      })
    ).toBeUndefined();
  });

  it("leaves the window alone when the switch does not turn on", () => {
    expect(
      activationCutoff({
        wasActive: true,
        willBeActive: false,
        hasRunBefore: true,
        now: NOW,
      })
    ).toBeUndefined();
    expect(
      activationCutoff({
        wasActive: true,
        willBeActive: true,
        hasRunBefore: true,
        now: NOW,
      })
    ).toBeUndefined();
  });

  it("tightens the poller lookback to the campaign's window, never widens it", () => {
    const lookback = Date.parse("2026-09-12T12:00:00.000Z");
    const activated = new Date("2026-09-14T12:00:00.000Z");
    expect(effectiveCommentCutoffMs(lookback, activated)).toBe(
      activated.getTime()
    );

    const older = new Date("2026-09-01T12:00:00.000Z");
    expect(effectiveCommentCutoffMs(lookback, older)).toBe(lookback);
    expect(effectiveCommentCutoffMs(lookback, null)).toBe(lookback);
  });
});

describe("DM retry safety", () => {
  it("retries only failures Meta rejected before delivery", () => {
    expect(isRetryableSendError(new TokenExpiredError("expired"))).toBe(true);
    expect(isRetryableSendError(new RateLimitError("slow down"))).toBe(true);
    // The exact error Meta returns for private replies it has already
    // delivered. Retrying it is what duplicates the DM.
    expect(
      isRetryableSendError(
        new MetaApiError(1, undefined, undefined, "An unknown error has occurred")
      )
    ).toBe(false);
    expect(isRetryableSendError(new Error("socket hang up"))).toBe(false);
  });

  it("treats an ambiguous failure as a spent private reply", () => {
    expect(dmLegSettled({ status: "FAILED", retryable: false })).toBe(true);
    expect(dmLegSettled({ status: "FAILED", retryable: true })).toBe(false);
    expect(dmLegSettled({ status: "SENT", retryable: false })).toBe(true);
    expect(dmLegSettled({ status: "SKIPPED_DEDUP", retryable: false })).toBe(true);
    expect(dmLegSettled({ status: "SKIPPED_RATE_LIMIT", retryable: false })).toBe(
      false
    );
    expect(dmLegSettled(null)).toBe(false);
    // In-flight: the job doing the work reads this and must not skip itself.
    expect(dmLegSettled({ status: "PENDING", retryable: false })).toBe(false);
  });

  it("never lets a sweep pile onto a comment already in flight", () => {
    expect(sweepMayEnqueue(null)).toBe(true);
    expect(sweepMayEnqueue({ status: "PENDING", retryable: false })).toBe(false);
    expect(sweepMayEnqueue({ status: "FAILED", retryable: false })).toBe(false);
    expect(sweepMayEnqueue({ status: "FAILED", retryable: true })).toBe(true);
    expect(sweepMayEnqueue({ status: "SKIPPED_RATE_LIMIT", retryable: false })).toBe(
      true
    );
    expect(sweepMayEnqueue({ status: "SENT", retryable: false })).toBe(false);
  });
});
