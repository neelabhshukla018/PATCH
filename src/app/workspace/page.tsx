import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, FolderGit2, Terminal } from "lucide-react";
import { PatchLogo } from "@/components/ui/patch-logo";
import { SignOutButton } from "@/components/workspace/sign-out-button";
import { requireOnboardedUser } from "@/lib/session";

export const metadata: Metadata = {
  title: "Workspace — PATCH",
  description: "Your authenticated PATCH coding workspace.",
};

async function WorkspaceContent() {
  const user = await requireOnboardedUser();
  const displayName = user.name || user.email.split("@")[0];

  return (
    <div className="min-h-screen bg-[#faf9f6] text-[#111110]">
      <header className="border-b border-[#e8e6df] bg-[#faf9f6]/92 backdrop-blur-md">
        <div className="mx-auto flex h-[74px] max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/" aria-label="PATCH home">
              <PatchLogo size="sm" variant="dark" />
            </Link>
            <span className="hidden h-4 w-px bg-[#d8d5cb] sm:block" />
            <span className="hidden font-mono text-[11px] uppercase tracking-[0.14em] text-[#5c5b55] sm:block">
              Workspace
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <div className="text-[13px] font-medium text-[#111110]">
                {displayName}
              </div>
              <div className="font-mono text-[11px] text-[#5c5b55]">
                {user.username ? `@${user.username}` : user.email}
              </div>
            </div>
            <SignOutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="space-y-8">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full bg-[#ddf272] px-3 py-1 font-mono text-[11px] font-medium text-[#2b3407]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Authenticated session active
            </div>
            <h1 className="font-serif text-[38px] font-normal leading-[1.06] tracking-[-0.02em] text-[#111110] sm:text-[46px]">
              Welcome, {displayName}.
            </h1>
            <p className="max-w-xl text-[15px] leading-relaxed text-[#5c5b55]">
              Your PATCH workspace is ready. Connect a repository when you want
              to start exploring, reviewing, and shipping diffs.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="card-float-sm rounded-[22px] p-5">
              <div className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#ddf272] text-[#2b3407]">
                <FolderGit2 className="h-4 w-4" />
              </div>
              <div className="text-[14px] font-semibold text-[#111110]">
                Account
              </div>
              <p className="mt-1 font-mono text-[12px] text-[#5c5b55]">
                {user.email}
              </p>
            </div>

            <div className="card-float-sm rounded-[22px] p-5">
              <div className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#c9bef7] text-[#25194d]">
                <Terminal className="h-4 w-4" />
              </div>
              <div className="text-[14px] font-semibold text-[#111110]">
                Primary focus
              </div>
              <p className="mt-1 text-[13px] text-[#5c5b55]">
                {user.primaryUseCase || "General development"}
              </p>
            </div>

            <div className="card-float-sm rounded-[22px] p-5">
              <div className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#fac59f] text-[#472108]">
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <div className="text-[14px] font-semibold text-[#111110]">
                Verification
              </div>
              <p className="mt-1 text-[13px] text-[#5c5b55]">
                {user.emailVerified ? "Email verified" : "Pending verification"}
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function WorkspacePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#faf9f6] text-[#5c5b55]">
          <div className="flex flex-col items-center gap-3">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#e8e6df] border-t-[#111110]" />
            <span className="font-mono text-xs">Loading workspace...</span>
          </div>
        </div>
      }
    >
      <WorkspaceContent />
    </Suspense>
  );
}
