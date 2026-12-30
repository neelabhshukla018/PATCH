"use client";

import Link from "next/link";
import { BookOpen, ChevronLeft } from "lucide-react";
import { PatchLogo } from "@/components/ui/patch-logo";
import {
  UserProfileMenu,
  type WorkspaceUserSummary,
} from "@/components/workspace/user-profile-menu";

interface WorkspaceHeaderProps {
  user: WorkspaceUserSummary;
  sectionLabel?: string;
  backHref?: string;
  backLabel?: string;
  transparent?: boolean;
}

export function WorkspaceHeader({
  user,
  sectionLabel = "Workspace",
  backHref,
  backLabel,
  transparent = false,
}: WorkspaceHeaderProps) {
  return (
    <header
      className={
        transparent
          ? "relative z-30 bg-transparent"
          : "sticky top-0 z-30 border-b border-[#e8e6df]/90 bg-[#faf9f6]/92 backdrop-blur-md"
      }
    >
      <div
        className={
          transparent
            ? "flex h-[70px] w-full items-center justify-between gap-4 px-5 sm:px-7 lg:px-9"
            : "mx-auto flex h-[70px] max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8"
        }
      >
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/workspace"
            aria-label="PATCH workspace home"
            className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110]/20"
          >
            <PatchLogo size="sm" variant="dark" />
          </Link>

          <span
            className={
              transparent
                ? "hidden h-4 w-px bg-[#111110]/25 sm:block"
                : "hidden h-4 w-px bg-[#d8d5cb] sm:block"
            }
          />

          {backHref ? (
            <Link
              href={backHref}
              className={
                transparent
                  ? "hidden items-center gap-1 rounded-full px-2.5 py-1 text-[12.5px] font-medium text-[#111110]/80 transition-colors hover:bg-white/40 hover:text-[#111110] sm:inline-flex"
                  : "hidden items-center gap-1 rounded-full px-2.5 py-1 text-[12.5px] font-medium text-[#5c5b55] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110] sm:inline-flex"
              }
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>{backLabel || "Back"}</span>
            </Link>
          ) : (
            <span
              className={
                transparent
                  ? "hidden font-mono text-[11px] uppercase tracking-[0.14em] text-[#111110]/75 sm:block"
                  : "hidden font-mono text-[11px] uppercase tracking-[0.14em] text-[#5c5b55] sm:block"
              }
            >
              {sectionLabel}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3">
          <Link
            href="/workspace/docs"
            className={
              transparent
                ? "hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium text-[#111110]/80 transition-colors hover:bg-white/40 hover:text-[#111110] sm:inline-flex"
                : "hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium text-[#5c5b55] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110] sm:inline-flex"
            }
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Docs</span>
          </Link>

          <UserProfileMenu user={user} />
        </div>
      </div>
    </header>
  );
}
