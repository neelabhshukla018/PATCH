import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth, SESSION_MAX_AGE_SECONDS, type Session } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const SESSION_MAX_AGE_MS = SESSION_MAX_AGE_SECONDS * 1000;

const SESSION_COOKIE_MARKERS = [
  "better-auth.session_token=",
  "__Secure-better-auth.session_token=",
];

function hasSessionCookieHeader(cookieHeader: string | null): boolean {
  if (!cookieHeader) return false;
  return SESSION_COOKIE_MARKERS.some((marker) => cookieHeader.includes(marker));
}

function isSessionExpired(session: Session): boolean {
  const now = Date.now();
  const expiresAt = new Date(session.session.expiresAt).getTime();
  const createdAt = new Date(session.session.createdAt).getTime();

  if (Number.isNaN(expiresAt) || expiresAt <= now) {
    return true;
  }

  // Enforce strict 24-hour absolute expiry even for older sessions issued
  // before disableSessionRefresh was enabled.
  if (Number.isNaN(createdAt) || now - createdAt >= SESSION_MAX_AGE_MS) {
    return true;
  }

  return false;
}

export const getServerSession = cache(async (): Promise<Session | null> => {
  const requestHeaders = await headers();

  // Fast-path unauthenticated requests without invoking Better Auth / DB
  if (!hasSessionCookieHeader(requestHeaders.get("cookie"))) {
    return null;
  }

  try {
    const session = await auth.api.getSession({
      headers: requestHeaders,
    });
    if (!session) {
      return null;
    }

    if (isSessionExpired(session)) {
      await prisma.session
        .delete({ where: { id: session.session.id } })
        .catch(() => {});
      return null;
    }

    return session;
  } catch (error) {
    console.error(
      "[auth] Failed to resolve server session:",
      error instanceof Error ? error.message : "unknown error"
    );
    return null;
  }
});

export interface PatchProfile {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  username: string | null;
  primaryUseCase: string | null;
  onboardingCompleted: boolean;
  createdAt: Date;
}

export const getCurrentUserProfile = cache(
  async (): Promise<PatchProfile | null> => {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return null;
    }

    // Reuse cached session user fields once onboarding is complete to avoid
    // a redundant remote DB round-trip on every auth redirect and page load.
    const u = session.user as Partial<PatchProfile> & {
      id: string;
      email: string;
      name?: string;
      emailVerified?: boolean;
      createdAt?: Date | string;
    };

    if (u.onboardingCompleted === true) {
      return {
        id: u.id,
        name: u.name ?? "",
        email: u.email,
        emailVerified: Boolean(u.emailVerified),
        image: u.image ?? null,
        username: u.username ?? null,
        primaryUseCase: u.primaryUseCase ?? null,
        onboardingCompleted: true,
        createdAt:
          u.createdAt instanceof Date
            ? u.createdAt
            : new Date(u.createdAt ?? Date.now()),
      };
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        id: true,
        name: true,
        email: true,
        emailVerified: true,
        image: true,
        username: true,
        primaryUseCase: true,
        onboardingCompleted: true,
        createdAt: true,
      },
    });

    return user;
  }
);

export async function requireAuthenticatedUser(): Promise<PatchProfile> {
  const user = await getCurrentUserProfile();
  if (!user) {
    redirect("/login");
  }
  return user;
}

export async function requireOnboardedUser(): Promise<PatchProfile> {
  const user = await requireAuthenticatedUser();
  if (!user.onboardingCompleted) {
    redirect("/onboarding");
  }
  return user;
}
