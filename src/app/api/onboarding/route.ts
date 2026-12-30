import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";

const onboardingSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Display name must be at least 2 characters.")
    .max(60, "Display name must be 60 characters or fewer."),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .transform((val) => (val && val.length > 0 ? val : null))
    .refine(
      (val) => val === null || /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])?$/.test(val),
      "Username must be 3–30 characters using lowercase letters, numbers, or hyphens."
    ),
  primaryUseCase: z
    .string()
    .trim()
    .max(60)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : null)),
});

export async function POST(request: Request) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Please sign in to complete onboarding." },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = onboardingSchema.safeParse(body);

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        { error: firstIssue?.message || "Please check your details and try again." },
        { status: 400 }
      );
    }

    const { name, username, primaryUseCase } = parsed.data;

    if (username) {
      const existing = await prisma.user.findFirst({
        where: {
          username,
          NOT: { id: session.user.id },
        },
        select: { id: true },
      });

      if (existing) {
        return NextResponse.json(
          { error: "That username is already taken. Try another one." },
          { status: 409 }
        );
      }
    }

    const updated = await prisma.user.update({
      where: { id: session.user.id },
      data: {
        name,
        username,
        primaryUseCase,
        onboardingCompleted: true,
      },
      select: {
        id: true,
        name: true,
        username: true,
        primaryUseCase: true,
        onboardingCompleted: true,
      },
    });

    const response = NextResponse.json({ user: updated });

    // Invalidate Better Auth's cookieCache so the next navigation reads the
    // updated onboardingCompleted flag and profile fields immediately.
    const isProduction = process.env.NODE_ENV === "production";
    for (const cookieName of [
      "better-auth.session_data",
      "__Secure-better-auth.session_data",
    ]) {
      response.cookies.set(cookieName, "", {
        httpOnly: true,
        sameSite: "lax",
        secure: isProduction,
        path: "/",
        maxAge: 0,
      });
    }

    return response;
  } catch (error) {
    console.error(
      "[onboarding] Failed to save profile:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to save your profile right now. Please try again." },
      { status: 500 }
    );
  }
}
