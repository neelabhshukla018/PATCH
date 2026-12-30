import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import {
  createSignedInstallState,
  getGitHubAppInstallUrl,
} from "@/lib/github-app";

export async function GET(request: Request) {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const state = createSignedInstallState(session.user.id);
  const installUrl = getGitHubAppInstallUrl(state);

  if (!installUrl) {
    const fallbackUrl = new URL("/workspace?github=not_configured", request.url);
    return NextResponse.redirect(fallbackUrl);
  }

  const response = NextResponse.redirect(installUrl);
  response.cookies.set("patch_gh_install_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/github/callback",
    maxAge: 60 * 15, // 15 minutes
  });
  return response;
}
