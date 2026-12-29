export type DiffLineType = "context" | "removed" | "added" | "empty";

export interface DiffSideLine {
  lineNo: number | null;
  text: string;
  type: DiffLineType;
}

export interface DiffFileExample {
  id: string;
  path: string;
  language: string;
  summary: string;
  additions: number;
  deletions: number;
  rows: Array<{
    left: DiffSideLine;
    right: DiffSideLine;
  }>;
}

export const DIFF_EXAMPLES: DiffFileExample[] = [
  {
    id: "middleware",
    path: "src/middleware.ts",
    language: "TypeScript",
    summary: "Enforce httpOnly session check on protected routes with safe ?next redirect.",
    additions: 11,
    deletions: 3,
    rows: [
      {
        left: { lineNo: 1, text: 'import { NextResponse } from "next/server";', type: "context" },
        right: { lineNo: 1, text: 'import { NextResponse } from "next/server";', type: "context" },
      },
      {
        left: { lineNo: 2, text: 'import type { NextRequest } from "next/server";', type: "context" },
        right: { lineNo: 2, text: 'import type { NextRequest } from "next/server";', type: "context" },
      },
      {
        left: { lineNo: 3, text: "", type: "context" },
        right: { lineNo: 3, text: "", type: "context" },
      },
      {
        left: { lineNo: 4, text: "// TODO: add session validation before launch", type: "removed" },
        right: { lineNo: 4, text: 'const PROTECTED = ["/dashboard", "/settings"];', type: "added" },
      },
      {
        left: { lineNo: 5, text: "export function middleware(req: NextRequest) {", type: "context" },
        right: { lineNo: 5, text: "export function middleware(req: NextRequest) {", type: "context" },
      },
      {
        left: { lineNo: 6, text: "  const { pathname } = req.nextUrl;", type: "context" },
        right: { lineNo: 6, text: "  const { pathname } = req.nextUrl;", type: "context" },
      },
      {
        left: { lineNo: 7, text: '  if (pathname.startsWith("/admin")) {', type: "removed" },
        right: { lineNo: 7, text: "  const needsAuth = PROTECTED.some((p) => pathname.startsWith(p));", type: "added" },
      },
      {
        left: { lineNo: 8, text: "    return NextResponse.next();", type: "removed" },
        right: { lineNo: 8, text: "  if (!needsAuth) return NextResponse.next();", type: "added" },
      },
      {
        left: { lineNo: null, text: "", type: "empty" },
        right: { lineNo: 9, text: "", type: "added" },
      },
      {
        left: { lineNo: null, text: "", type: "empty" },
        right: { lineNo: 10, text: '  const token = req.cookies.get("patch_session")?.value;', type: "added" },
      },
      {
        left: { lineNo: null, text: "", type: "empty" },
        right: { lineNo: 11, text: "  if (!token) {", type: "added" },
      },
      {
        left: { lineNo: null, text: "", type: "empty" },
        right: { lineNo: 12, text: '    const url = new URL("/sign-in", req.url);', type: "added" },
      },
      {
        left: { lineNo: null, text: "", type: "empty" },
        right: { lineNo: 13, text: '    url.searchParams.set("next", pathname);', type: "added" },
      },
      {
        left: { lineNo: null, text: "", type: "empty" },
        right: { lineNo: 14, text: "    return NextResponse.redirect(url);", type: "added" },
      },
      {
        left: { lineNo: 9, text: "  }", type: "context" },
        right: { lineNo: 15, text: "  }", type: "context" },
      },
      {
        left: { lineNo: 10, text: "  return NextResponse.next();", type: "context" },
        right: { lineNo: 16, text: "  return NextResponse.next();", type: "context" },
      },
      {
        left: { lineNo: 11, text: "}", type: "context" },
        right: { lineNo: 17, text: "}", type: "context" },
      },
    ],
  },
  {
    id: "auth-guard",
    path: "src/components/auth-guard.tsx",
    language: "TSX",
    summary: "Replace client-side flicker check with async Server Component guard.",
    additions: 7,
    deletions: 5,
    rows: [
      {
        left: { lineNo: 1, text: '"use client";', type: "removed" },
        right: { lineNo: 1, text: 'import { redirect } from "next/navigation";', type: "added" },
      },
      {
        left: { lineNo: 2, text: 'import { useEffect } from "react";', type: "removed" },
        right: { lineNo: 2, text: 'import { getSession } from "@/lib/auth";', type: "added" },
      },
      {
        left: { lineNo: 3, text: "", type: "context" },
        right: { lineNo: 3, text: "", type: "context" },
      },
      {
        left: { lineNo: 4, text: "export function AuthGuard({ children }: Props) {", type: "removed" },
        right: { lineNo: 4, text: "export async function AuthGuard({ children }: Props) {", type: "added" },
      },
      {
        left: { lineNo: 5, text: "  useEffect(() => {", type: "removed" },
        right: { lineNo: 5, text: "  const session = await getSession();", type: "added" },
      },
      {
        left: { lineNo: 6, text: '    if (!localStorage.getItem("token")) location.href = "/sign-in";', type: "removed" },
        right: { lineNo: 6, text: '  if (!session) redirect("/sign-in");', type: "added" },
      },
      {
        left: { lineNo: 7, text: "  }, []);", type: "context" },
        right: { lineNo: null, text: "", type: "empty" },
      },
      {
        left: { lineNo: 8, text: "", type: "context" },
        right: { lineNo: 7, text: "", type: "context" },
      },
      {
        left: { lineNo: 9, text: "  return <>{children}</>;", type: "context" },
        right: { lineNo: 8, text: "  return <>{children}</>;", type: "context" },
      },
      {
        left: { lineNo: 10, text: "}", type: "context" },
        right: { lineNo: 9, text: "}", type: "context" },
      },
    ],
  },
];
