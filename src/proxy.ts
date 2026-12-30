import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const SESSION_COOKIE_NAMES = [
  "better-auth.session_token",
  "__Secure-better-auth.session_token",
];

function hasSessionCookie(request: NextRequest): boolean {
  return SESSION_COOKIE_NAMES.some((name) =>
    Boolean(request.cookies.get(name)?.value)
  );
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isAuthenticated = hasSessionCookie(request);

  // Protect workspace and onboarding for signed-out visitors
  if (
    (pathname.startsWith("/workspace") || pathname.startsWith("/onboarding")) &&
    !isAuthenticated
  ) {
    const loginUrl = new URL("/login", request.url);
    return NextResponse.redirect(loginUrl);
  }

  // Keep signed-in users inside the Workspace; landing page requires signing out
  if (pathname === "/" && isAuthenticated) {
    const workspaceUrl = new URL("/workspace", request.url);
    return NextResponse.redirect(workspaceUrl);
  }

  // Keep signed-in users inside /workspace/docs instead of public /docs
  if (
    (pathname === "/docs" || pathname.startsWith("/docs/")) &&
    isAuthenticated
  ) {
    const targetPath = `/workspace${pathname}`;
    const workspaceDocsUrl = new URL(targetPath, request.url);
    return NextResponse.redirect(workspaceDocsUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/docs", "/docs/:path*", "/workspace/:path*", "/onboarding/:path*"],
};
