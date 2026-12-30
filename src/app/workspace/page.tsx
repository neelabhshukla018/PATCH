import { Suspense } from "react";
import type { Metadata } from "next";
import { requireOnboardedUser } from "@/lib/session";
import { listUserProjects } from "@/lib/projects";
import { WorkspaceDashboard } from "@/components/workspace/workspace-dashboard";
import { WorkspaceDashboardSkeleton } from "@/components/skeletons";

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
    <Suspense fallback={<WorkspaceDashboardSkeleton />}>
      <WorkspaceContent searchParams={searchParams} />
    </Suspense>
  );
}
