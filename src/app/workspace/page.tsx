import { Suspense } from "react";
import type { Metadata } from "next";
import { requireOnboardedUser } from "@/lib/session";
import { listUserProjects } from "@/lib/projects";
import { WorkspaceDashboard } from "@/components/workspace/workspace-dashboard";

export const metadata: Metadata = {
  title: "Workspace — PATCH",
  description: "Your authenticated PATCH coding workspace.",
};

interface WorkspacePageProps {
  searchParams: Promise<{ github?: string }>;
}

async function WorkspaceContent({ searchParams }: WorkspacePageProps) {
  const user = await requireOnboardedUser();
  const [projects, params] = await Promise.all([
    listUserProjects(user.id),
    searchParams,
  ]);

  return (
    <WorkspaceDashboard
      user={{
        name: user.name,
        email: user.email,
        image: user.image,
        username: user.username,
        primaryUseCase: user.primaryUseCase,
        emailVerified: user.emailVerified,
      }}
      initialProjects={projects}
      githubCallbackStatus={params.github ?? null}
    />
  );
}

export default function WorkspacePage({ searchParams }: WorkspacePageProps) {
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
      <WorkspaceContent searchParams={searchParams} />
    </Suspense>
  );
}
