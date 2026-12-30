import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth, type Session } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function getServerSession(): Promise<Session | null> {
  const requestHeaders = await headers();
  try {
    const session = await auth.api.getSession({
      headers: requestHeaders,
    });
    return session ?? null;
  } catch (error) {
    console.error(
      "[auth] Failed to resolve server session:",
      error instanceof Error ? error.message : "unknown error"
    );
    return null;
  }
}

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

export async function getCurrentUserProfile(): Promise<PatchProfile | null> {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return null;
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
