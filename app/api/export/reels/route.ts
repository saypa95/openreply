import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import {
  getAllUserMedia,
  getMedia,
  getMediaInsights,
  getUserInfo,
  MetaApiError,
  PermissionError,
  type InstagramMedia,
  type InstagramMediaInsights,
} from "@/lib/meta/client";
import { decryptToken } from "@/lib/meta/oauth";

/**
 * Read-only export of Reels and their insights for local analytics tools
 * (mc-marketing). Bearer `STATS_EXPORT_SECRET`. The Instagram token never
 * leaves this server; only media fields and metrics are returned.
 *
 *   GET /api/export/reels?limit=30[&username=…]   latest reels with insights
 *   GET /api/export/reels?id=<mediaId>            one media with a fresh media_url
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_LIMIT = 100;
const INSIGHTS_CONCURRENCY = 8;
const REEL_METRICS = [
  "views",
  "reach",
  "likes",
  "comments",
  "saved",
  "shares",
  "total_interactions",
  "ig_reels_avg_watch_time",
  "ig_reels_video_view_total_time",
];
const BASIC_METRICS = ["views", "reach", "likes", "comments", "saved", "shares"];

function authorized(request: NextRequest): boolean {
  const secret = process.env.STATS_EXPORT_SECRET;
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function isReel(m: InstagramMedia): boolean {
  return m.media_product_type === "REELS" || m.media_type === "VIDEO";
}

async function insightsFor(
  token: string,
  mediaId: string
): Promise<{ insights: InstagramMediaInsights | null; error?: string }> {
  try {
    return { insights: await getMediaInsights(token, mediaId, REEL_METRICS) };
  } catch (err) {
    if (err instanceof PermissionError) {
      return { insights: null, error: "insights permission missing" };
    }
    // Some metrics are not valid for every media; retry with the basic set.
    try {
      return { insights: await getMediaInsights(token, mediaId, BASIC_METRICS) };
    } catch (err2) {
      return {
        insights: null,
        error: err2 instanceof Error ? err2.message : "insights failed",
      };
    }
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker())
  );
  return results;
}

function shape(m: InstagramMedia, ins: InstagramMediaInsights | null, error?: string) {
  return {
    id: m.id,
    timestamp: m.timestamp,
    permalink: m.permalink ?? null,
    caption: m.caption ?? null,
    media_type: m.media_type,
    media_product_type: m.media_product_type ?? null,
    media_url: m.media_url ?? null,
    thumbnail_url: m.thumbnail_url ?? null,
    like_count: m.like_count ?? null,
    comments_count: m.comments_count ?? null,
    insights: ins,
    ...(error ? { insights_error: error } : {}),
  };
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const params = request.nextUrl.searchParams;
  const username = params.get("username");
  const account = await prisma.instagramAccount.findFirst({
    where: { accessToken: { not: "" }, ...(username ? { username } : {}) },
    orderBy: { connectedAt: "asc" },
    select: { username: true, accessToken: true, tokenExpiresAt: true },
  });
  if (!account) {
    return NextResponse.json({ error: "No connected Instagram account" }, { status: 404 });
  }

  try {
    const token = decryptToken(account.accessToken);
    const fetchedAt = new Date().toISOString();

    const id = params.get("id");
    if (id) {
      const media = await getMedia(token, id);
      const { insights, error } = isReel(media)
        ? await insightsFor(token, media.id)
        : { insights: null, error: undefined };
      return NextResponse.json({
        account: account.username,
        fetched_at: fetchedAt,
        media: shape(media, insights, error),
      });
    }

    const parsed = Number.parseInt(params.get("limit") ?? "30", 10);
    const limit = Math.min(Math.max(Number.isFinite(parsed) ? parsed : 30, 1), MAX_LIMIT);

    // Fetch extra media so non-reel posts don't eat the limit.
    const media = (await getAllUserMedia(token, Math.min(limit * 3, 300)))
      .filter(isReel)
      .slice(0, limit);
    const insights = await mapWithConcurrency(media, INSIGHTS_CONCURRENCY, (m) =>
      insightsFor(token, m.id)
    );
    const user = await getUserInfo(token).catch(() => null);

    return NextResponse.json({
      account: account.username,
      followers_count: user?.followers_count ?? null,
      token_expires_at: account.tokenExpiresAt,
      fetched_at: fetchedAt,
      reels: media.map((m, i) => shape(m, insights[i].insights, insights[i].error)),
    });
  } catch (err) {
    const status = err instanceof MetaApiError && err.code === 190 ? 409 : 502;
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Export failed",
        ...(status === 409 ? { hint: "Reconnect Instagram in openreply settings" } : {}),
      },
      { status }
    );
  }
}
