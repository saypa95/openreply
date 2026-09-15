/**
 * When a campaign is allowed to start answering.
 *
 * A campaign only ever replies to comments posted after its
 * `answerCommentsSince` instant. Two rules decide that instant, and they exist
 * for opposite reasons:
 *
 *   - A brand new campaign looks back {@link NEW_CAMPAIGN_BACKFILL_HOURS}. You
 *     post a reel, forget to set the campaign up, and build it that evening —
 *     the people who commented in between still get their DM.
 *
 *   - A campaign that has run before and is switched back on starts from the
 *     moment of the switch. Otherwise enabling it replays every matching
 *     comment inside the poller's lookback window straight into people's DMs,
 *     which is exactly how this account spammed its customers on 2026-09-14.
 */

/** How far a newly created campaign may look back for comments to answer. */
export const NEW_CAMPAIGN_BACKFILL_HOURS = 48;

/** The window a campaign starts life with. */
export function newCampaignCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - NEW_CAMPAIGN_BACKFILL_HOURS * 60 * 60 * 1000);
}

/**
 * The cutoff to store when a campaign is switched on, or `undefined` when the
 * switch should not move it.
 *
 * `hasRunBefore` is what separates the two rules: a campaign that never sent
 * anything keeps the 48-hour window it was created with (creating it paused and
 * enabling it a minute later behaves like creating it enabled), while one with
 * history starts clean.
 */
export function activationCutoff({
  wasActive,
  willBeActive,
  hasRunBefore,
  now = new Date(),
}: {
  wasActive: boolean;
  willBeActive: boolean;
  hasRunBefore: boolean;
  now?: Date;
}): Date | undefined {
  const switchedOn = !wasActive && willBeActive;
  if (!switchedOn || !hasRunBefore) return undefined;
  return now;
}

/**
 * The oldest comment a sweep may act on for this campaign: the poller's own
 * lookback window, tightened by the campaign's activation cutoff.
 */
export function effectiveCommentCutoffMs(
  lookbackSinceMs: number,
  answerCommentsSince: Date | null
): number {
  if (!answerCommentsSince) return lookbackSinceMs;
  return Math.max(lookbackSinceMs, answerCommentsSince.getTime());
}
