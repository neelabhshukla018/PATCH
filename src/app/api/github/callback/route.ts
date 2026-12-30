import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getServerSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import {
  getGitHubInstallationDetails,
  verifySignedInstallState,
} from "@/lib/github-app";
import type { Prisma } from "@/generated/prisma/client";

export async function GET(request: Request) {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const url = new URL(request.url);
  const installationIdParam = url.searchParams.get("installation_id");
  const stateParam = url.searchParams.get("state");
  const setupAction = url.searchParams.get("setup_action");

  const cookieStore = await cookies();
  const stateCookie = cookieStore.get("patch_gh_install_state")?.value ?? null;

  const clearStateAndRedirect = (status: string) => {
    const response = NextResponse.redirect(
      new URL(`/workspace?github=${encodeURIComponent(status)}`, request.url)
    );
    response.cookies.delete({
      name: "patch_gh_install_state",
      path: "/api/github/callback",
    });
    return response;
  };

  if (setupAction === "request") {
    return clearStateAndRedirect("pending_approval");
  }

  if (!installationIdParam || !/^\d+$/.test(installationIdParam)) {
    return clearStateAndRedirect("missing_installation");
  }

  // Verify CSRF state matches both query param and HttpOnly cookie bound to userId
  if (
    !stateCookie ||
    !stateParam ||
    stateCookie !== stateParam ||
    !verifySignedInstallState(stateParam, session.user.id)
  ) {
    return clearStateAndRedirect("invalid_state");
  }

  try {
    const details = await getGitHubInstallationDetails(installationIdParam);

    // For personal User installations, verify ownership against the user's
    // linked GitHub OAuth account ID if one exists.
    if (details.account.type === "User") {
      const githubAccount = await prisma.account.findFirst({
        where: {
          userId: session.user.id,
          providerId: "github",
        },
        select: { accountId: true },
      });

      if (
        githubAccount?.accountId &&
        /^\d+$/.test(githubAccount.accountId) &&
        Number(githubAccount.accountId) !== details.account.id
      ) {
        return clearStateAndRedirect("account_mismatch");
      }
    }

    const installationId = BigInt(details.id);

    await prisma.gitHubInstallation.upsert({
      where: {
        userId_installationId: {
          userId: session.user.id,
          installationId,
        },
      },
      update: {
        accountLogin: details.account.login,
        accountType: details.account.type,
        accountAvatarUrl: details.account.avatar_url ?? null,
        repositorySelection: details.repository_selection,
        permissions: details.permissions as unknown as Prisma.InputJsonValue,
      },
      create: {
        userId: session.user.id,
        installationId,
        accountLogin: details.account.login,
        accountType: details.account.type,
        accountAvatarUrl: details.account.avatar_url ?? null,
        repositorySelection: details.repository_selection,
        permissions: details.permissions as unknown as Prisma.InputJsonValue,
      },
    });

    return clearStateAndRedirect("connected");
  } catch (error) {
    console.error(
      "[github] Callback verification failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return clearStateAndRedirect("error");
  }
}
