import { prisma } from "@/lib/db/client";
import { TokenExpiredError } from "@/lib/meta/client";

/** No account row at all — the workspace has never connected Instagram. */
export const INSTAGRAM_NOT_CONNECTED =
  "Instagram account not connected. Please connect your account first.";

/**
 * There is an account, but its credentials are gone: either it was
 * disconnected (token cleared) or Instagram invalidated the session — which it
 * does on a password change, long before `tokenExpiresAt` is reached, so the
 * refresh cron never sees it coming. Both need the same fix: run OAuth again.
 */
export const INSTAGRAM_RECONNECT_REQUIRED =
  "Instagram session expired. Reconnect the account in Settings.";

/**
 * True when a Meta call failed because the token is no longer valid, so the UI
 * can send the user to reconnect instead of showing a generic failure.
 */
export function isReconnectRequired(error: unknown): boolean {
  return error instanceof TokenExpiredError;
}

export async function canConnectInstagramAccount({
  workspaceId,
  instagramId,
}: {
  workspaceId: string;
  instagramId: string;
}) {
  const existingAccount = await prisma.instagramAccount.findUnique({
    where: { instagramId },
    select: {
      workspaceId: true,
      accessToken: true,
      _count: { select: { automations: true } },
    },
  });

  if (existingAccount && existingAccount.workspaceId !== workspaceId) {
    // `instagramId` is globally unique, so a row held by another workspace
    // would block this one forever. A disconnected row with nothing left
    // hanging off it is dead weight, and the connect may claim it; one that
    // still owns campaigns must be cleaned up in its own workspace first,
    // otherwise connecting here would silently drag them along.
    const isAbandoned =
      existingAccount.accessToken === "" &&
      existingAccount._count.automations === 0;

    if (!isAbandoned) {
      return {
        allowed: false,
        reason: "already_connected" as const,
      };
    }
  }

  return {
    allowed: true,
    reason: null,
  };
}

export async function getWorkspaceInstagramAccount(
  workspaceId: string,
  instagramAccountId?: string | null
) {
  if (instagramAccountId && instagramAccountId !== "all") {
    return prisma.instagramAccount.findFirst({
      where: { id: instagramAccountId, workspaceId },
    });
  }

  return prisma.instagramAccount.findFirst({
    where: { workspaceId },
    orderBy: { connectedAt: "desc" },
  });
}
