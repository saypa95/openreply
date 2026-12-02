import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: { instagramAccount: { findFirst: vi.fn() } },
}));

vi.mock("@/lib/db/client", () => ({ prisma: mockPrisma }));

import { GET } from "../app/api/export/reels/route";

function req(auth?: string) {
  return new NextRequest("https://example.test/api/export/reels", {
    headers: auth ? { authorization: auth } : {},
  });
}

describe("GET /api/export/reels", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STATS_EXPORT_SECRET = "test-secret";
  });
  afterEach(() => {
    delete process.env.STATS_EXPORT_SECRET;
  });

  it("rejects a request without the bearer secret", async () => {
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect(mockPrisma.instagramAccount.findFirst).not.toHaveBeenCalled();
  });

  it("rejects a wrong secret", async () => {
    const res = await GET(req("Bearer nope"));
    expect(res.status).toBe(401);
  });

  it("is closed when the secret is not configured", async () => {
    delete process.env.STATS_EXPORT_SECRET;
    const res = await GET(req("Bearer "));
    expect(res.status).toBe(401);
  });

  it("returns 404 when no account is connected", async () => {
    mockPrisma.instagramAccount.findFirst.mockResolvedValue(null);
    const res = await GET(req("Bearer test-secret"));
    expect(res.status).toBe(404);
  });
});
