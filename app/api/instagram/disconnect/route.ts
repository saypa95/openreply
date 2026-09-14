import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import {
  canManageWorkspace,
  getCurrentWorkspaceContext,
} from "@/lib/workspace-access";

/**
 * Disconnect an Instagram account.
 *
 * This only revokes the stored credentials: the account row, its campaigns, DM
 * history, tracked links and follower snapshots all stay. Deleting the row
 * instead would cascade every one of those away, which is never what
 * "disconnect" means — and reconnecting mints a new row id, so nothing would
 * come back. Clearing the token leaves the row's id intact, so the OAuth
 * callback's upsert (keyed on instagramId) revives the exact same campaigns.
 *
 * An empty `accessToken` is the established "no credentials" sentinel: the DM
 * worker fails jobs with "No Instagram access token available", the comment
 * sweep skips the account, and the refresh cron ignores it.
 */
export async function POST(request: NextRequest) {
  const context = await getCurrentWorkspaceContext();
  if (!context) {
    return NextResponse.json(
      { success: false, error: "Unauthorized" },
      { status: 401 }
    );
  }

  if (!canManageWorkspace(context.role)) {
    return NextResponse.json(
      { success: false, error: "Only owners and admins can disconnect accounts" },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const instagramAccountId =
    typeof body.instagramAccountId === "string" ? body.instagramAccountId : null;

  const { count } = await prisma.instagramAccount.updateMany({
    where: {
      workspaceId: context.workspaceId,
      ...(instagramAccountId ? { id: instagramAccountId } : {}),
    },
    data: {
      accessToken: "",
      tokenExpiresAt: null,
      webhookSubscribed: false,
    },
  });

  return NextResponse.json({ success: true, data: { disconnected: count } });
}
