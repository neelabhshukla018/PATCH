import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import {
  GITHUB_APP_REQUIRED_PERMISSIONS,
  GitHubApiError,
  getGitHubAppConfig,
  getGitHubAppInstallUrl,
  listAppInstallations,
} from "@/lib/github-app";
import { listUserGitHubInstallations } from "@/lib/projects";
import type { Prisma } from "@/generated/prisma/client";

export async function GET() {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    let config;
    try {
      config = getGitHubAppConfig();
    } catch (err) {
      const message =
        err instanceof GitHubApiError
          ? err.message
          : "GitHub App configuration is invalid.";
      return NextResponse.json({ error: message }, { status: 500 });
    }

    let installations = await listUserGitHubInstallations(session.user.id);

    // If the user already linked GitHub OAuth and installed the GitHub App
    // before coming through /api/github/install, match strictly by their
    // immutable numeric GitHub account ID (never by email or hardcoded ID).
    if (config && installations.length === 0) {
      const githubAccount = await prisma.account.findFirst({
        where: {
          userId: session.user.id,
          providerId: "github",
        },
        select: { accountId: true },
      });

      if (githubAccount?.accountId && /^\d+$/.test(githubAccount.accountId)) {
        const expectedAccountId = Number(githubAccount.accountId);
        try {
          const allInstallations = await listAppInstallations();
          const matching = allInstallations.filter(
            (inst) => inst.account.id === expectedAccountId
          );

          for (const inst of matching) {
            await prisma.gitHubInstallation.upsert({
              where: {
                userId_installationId: {
                  userId: session.user.id,
                  installationId: BigInt(inst.id),
                },
              },
              update: {
                accountLogin: inst.account.login,
                accountType: inst.account.type,
                accountAvatarUrl: inst.account.avatar_url ?? null,
                repositorySelection: inst.repository_selection,
                permissions: inst.permissions as unknown as Prisma.InputJsonValue,
              },
              create: {
                userId: session.user.id,
                installationId: BigInt(inst.id),
                accountLogin: inst.account.login,
                accountType: inst.account.type,
                accountAvatarUrl: inst.account.avatar_url ?? null,
                repositorySelection: inst.repository_selection,
                permissions: inst.permissions as unknown as Prisma.InputJsonValue,
              },
            });
          }

          if (matching.length > 0) {
            installations = await listUserGitHubInstallations(session.user.id);
          }
        } catch (err) {
          console.error(
            "[github] Auto-discovery lookup failed:",
            err instanceof Error ? err.message : "unknown error"
          );
        }
      }
    }

    return NextResponse.json({
      configured: Boolean(config),
      appSlug: config?.appSlug ?? null,
      installUrl: config ? "/api/github/install" : getGitHubAppInstallUrl(),
      requiredPermissions: GITHUB_APP_REQUIRED_PERMISSIONS,
      installations,
    });
  } catch (error) {
    console.error(
      "[github] Failed to fetch status:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to check GitHub connection status." },
      { status: 500 }
    );
  }
}
