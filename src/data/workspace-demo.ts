export interface DemoFile {
  path: string;
  name: string;
  folder: string;
  language: string;
  status: "modified" | "added" | "unchanged";
  highlightLines?: number[];
  code: string;
}

export interface AgentStep {
  id: string;
  number: string;
  label: string;
  detail: string;
  duration: string;
  activeFile: string;
  terminalLines: Array<{
    type: "cmd" | "info" | "success" | "muted";
    text: string;
  }>;
}

export const DEMO_PROMPT = "Add authentication to my Next.js application.";

export const DEMO_FILES: DemoFile[] = [
  {
    path: "src/lib/auth.ts",
    name: "auth.ts",
    folder: "src/lib",
    language: "typescript",
    status: "added",
    highlightLines: [1, 2, 11, 12, 13, 14, 15, 16, 17, 18, 19],
    code: `import { cookies } from "next/headers";
import { verifySessionToken, signSessionToken } from "./session";

export type SessionUser = {
  id: string;
  email: string;
  role: "admin" | "member";
};

export async function getSession(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get("patch_session")?.value;

  if (!token) return null;

  try {
    return await verifySessionToken(token);
  } catch {
    return null;
  }
}

export async function createSession(user: SessionUser) {
  const token = await signSessionToken(user);
  const store = await cookies();

  store.set("patch_session", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}`,
  },
  {
    path: "src/middleware.ts",
    name: "middleware.ts",
    folder: "src",
    language: "typescript",
    status: "modified",
    highlightLines: [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
    code: `import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const PROTECTED_ROUTES = ["/dashboard", "/settings", "/api/projects"];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isProtected = PROTECTED_ROUTES.some((route) =>
    pathname.startsWith(route)
  );

  if (!isProtected) return NextResponse.next();

  const token = request.cookies.get("patch_session")?.value;
  if (!token) {
    const loginUrl = new URL("/sign-in", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/settings/:path*", "/api/projects/:path*"],
};`,
  },
  {
    path: "src/app/api/auth/login/route.ts",
    name: "route.ts",
    folder: "src/app/api/auth/login",
    language: "typescript",
    status: "added",
    highlightLines: [8, 9, 10, 11, 12, 13, 14, 15, 16, 17],
    code: `import { NextResponse } from "next/server";
import { createSession } from "@/lib/auth";
import { verifyCredentials } from "@/lib/users";

export async function POST(request: Request) {
  const body = await request.json();

  if (!body?.email || !body?.password) {
    return NextResponse.json(
      { error: "Email and password are required." },
      { status: 400 }
    );
  }

  const user = await verifyCredentials(body.email, body.password);
  if (!user) {
    return NextResponse.json(
      { error: "Invalid credentials." },
      { status: 401 }
    );
  }

  await createSession({
    id: user.id,
    email: user.email,
    role: user.role,
  });

  return NextResponse.json({ ok: true, user: { id: user.id, email: user.email } });
}`,
  },
  {
    path: "src/components/auth-guard.tsx",
    name: "auth-guard.tsx",
    folder: "src/components",
    language: "tsx",
    status: "modified",
    highlightLines: [4, 5, 6, 7, 8, 9],
    code: `import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";

export async function AuthGuard({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();

  if (!session) {
    redirect("/sign-in");
  }

  return <>{children}</>;
}`,
  },
  {
    path: "tests/auth.test.ts",
    name: "auth.test.ts",
    folder: "tests",
    language: "typescript",
    status: "added",
    highlightLines: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
    code: `import { describe, it, expect } from "vitest";
import { middleware } from "@/middleware";
import { NextRequest } from "next/server";

describe("authentication middleware", () => {
  it("redirects unauthenticated requests from /dashboard", () => {
    const req = new NextRequest("http://localhost:3000/dashboard");
    const res = middleware(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/sign-in?next=%2Fdashboard");
  });

  it("allows public marketing routes through without a session", () => {
    const req = new NextRequest("http://localhost:3000/pricing");
    const res = middleware(req);

    expect(res.status).toBe(200);
  });
});`,
  },
  {
    path: "package.json",
    name: "package.json",
    folder: ".",
    language: "json",
    status: "unchanged",
    code: `{
  "name": "acme-web",
  "private": true,
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "test": "vitest run"
  },
  "dependencies": {
    "next": "16.5.3",
    "react": "19.3.1",
    "zod": "3.24.2"
  }
}`,
  },
];

export const AGENT_STEPS: AgentStep[] = [
  {
    id: "step-1",
    number: "Step 01",
    label: "Understanding repository",
    detail: "Indexed 42 source files · Next.js App Router + TypeScript detected.",
    duration: "0.4s",
    activeFile: "package.json",
    terminalLines: [
      { type: "cmd", text: "$ git status --short && ls src/app" },
      { type: "info", text: "→ On branch feat/auth-session (up to date with origin/main)" },
      { type: "muted", text: "  api/  dashboard/  globals.css  layout.tsx  page.tsx" },
      { type: "success", text: "✓ Next.js 16.5.3 App Router + TypeScript detected" },
    ],
  },
  {
    id: "step-2",
    number: "Step 02",
    label: "Exploring authentication files",
    detail: "Checked middleware, route handlers, cookies helper, and layout guards.",
    duration: "0.6s",
    activeFile: "src/middleware.ts",
    terminalLines: [
      { type: "cmd", text: "$ rg -l \"session|auth|cookies\" src/" },
      { type: "muted", text: "  src/middleware.ts" },
      { type: "muted", text: "  src/components/auth-guard.tsx" },
      { type: "info", text: "→ No existing auth provider configured." },
    ],
  },
  {
    id: "step-3",
    number: "Step 03",
    label: "Planning implementation",
    detail: "Drafted minimal cookie-session architecture with zero unnecessary deps.",
    duration: "0.8s",
    activeFile: "src/lib/auth.ts",
    terminalLines: [
      { type: "cmd", text: "$ mkdir -p src/lib src/app/api/auth/login tests" },
      { type: "info", text: "  + create  src/lib/auth.ts (getSession, createSession)" },
      { type: "info", text: "  ~ update  src/middleware.ts (protect /dashboard, /settings)" },
      { type: "info", text: "  + create  src/app/api/auth/login/route.ts" },
      { type: "info", text: "  ~ update  src/components/auth-guard.tsx" },
      { type: "info", text: "  + create  tests/auth.test.ts" },
    ],
  },
  {
    id: "step-4",
    number: "Step 04",
    label: "Updating components",
    detail: "Applied 5 targeted patches across server helpers, API route, and guard.",
    duration: "1.1s",
    activeFile: "src/app/api/auth/login/route.ts",
    terminalLines: [
      { type: "cmd", text: "$ git diff --stat" },
      { type: "success", text: "  src/lib/auth.ts                 | 34 ++++++++++" },
      { type: "success", text: "  src/middleware.ts               | 17 ++++-" },
      { type: "success", text: "  src/app/api/auth/login/route.ts | 29 ++++++++" },
      { type: "success", text: "  src/components/auth-guard.tsx   | 10 ++-" },
      { type: "muted", text: "  4 files changed, 85 insertions(+), 5 deletions(-)" },
    ],
  },
  {
    id: "step-5",
    number: "Step 05",
    label: "Running tests",
    detail: "Executed unit tests and typecheck. Ready for developer review.",
    duration: "1.3s",
    activeFile: "tests/auth.test.ts",
    terminalLines: [
      { type: "cmd", text: "$ npx tsc --noEmit && npm test -- tests/auth.test.ts" },
      { type: "muted", text: "  RUN  v2.1.8  acme-web" },
      { type: "success", text: "  ✓ authentication middleware > redirects unauthenticated requests (11ms)" },
      { type: "success", text: "  ✓ authentication middleware > allows public marketing routes (4ms)" },
      { type: "success", text: "✓ Test Files  1 passed (1)  ·  Tests  2 passed (2)  ·  Typecheck OK" },
    ],
  },
];
