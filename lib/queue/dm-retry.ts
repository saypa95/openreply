import { RateLimitError, TokenExpiredError } from "@/lib/meta/client";

type DmLogLike = {
  status: string;
  retryable: boolean;
};

/**
 * Whether a failed private reply can be attempted again.
 *
 * Meta is not honest about delivery: a private reply it has actually put in the
 * recipient's inbox can still come back as `code=1 An unknown error has
 * occurred`. Retrying that — the queue's own retries, or the next polling sweep
 * picking the comment up again — sends the same DM a second and third time.
 * That is what spammed this account's customers on 2026-09-14, five minutes
 * apart, once per sweep.
 *
 * So the only failures treated as retryable are the ones Meta rejected before
 * it could deliver anything: an invalid token and a rate limit. Everything else
 * is assumed delivered. The cost of being wrong is one lead that never gets its
 * DM; the cost of the opposite assumption is a customer getting the same
 * message every five minutes.
 */
export function isRetryableSendError(error: unknown): boolean {
  return error instanceof TokenExpiredError || error instanceof RateLimitError;
}

/**
 * Statuses that mean this comment's single private reply is spent — or may have
 * been. PENDING is not among them: it marks an attempt in flight, and the job
 * making that attempt is the one reading this.
 */
export const DM_LEG_SETTLED_STATUSES = [
  "SENT",
  "SKIPPED_DEDUP",
  "SKIPPED_PLAN_LIMIT",
] as const;

/**
 * Whether this comment's DM leg is finished — sent, or attempted in a way that
 * must not be repeated. Rows that provably never reached Instagram (a rate-limit
 * skip, a retryable failure) are excluded, so they can still be picked up.
 */
export function dmLegSettled(log: DmLogLike | null | undefined): boolean {
  if (!log) return false;
  if ((DM_LEG_SETTLED_STATUSES as readonly string[]).includes(log.status)) {
    return true;
  }
  return log.status === "FAILED" && !log.retryable;
}

/**
 * Whether a sweep may enqueue this comment again. Stricter than
 * {@link dmLegSettled}: a PENDING row is either in flight or died mid-send with
 * delivery unknown, and in both cases adding another job would risk a duplicate.
 * The queue owns the retries for its own jobs.
 */
export function sweepMayEnqueue(log: DmLogLike | null | undefined): boolean {
  if (!log) return true;
  if (log.status === "PENDING") return false;
  return !dmLegSettled(log);
}
