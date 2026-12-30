import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireOnboardedUser } from "@/lib/session";
import { getProjectSession } from "@/lib/projects/project-service";
import { ProjectSessionError } from "@/lib/projects/types";
import { prisma } from "@/lib/prisma";
import { ProjectWorkspaceShell } from "@/components/workspace/project-workspace-shell";
import { ProjectWorkspaceSkeleton } from "@/components/skeletons";

export const metadata: Metadata = {
  title: "Project Workspace — PATCH",
  description: "Focused project workspace inside PATCH.",
};

interface ProjectPageProps {
  params: Promise<{ projectId: string }>;
}

async function ProjectWorkspaceContent({ params }: ProjectPageProps) {
  const user = await requireOnboardedUser();
  const { projectId } = await params;

  let projectSession;
  try {
    projectSession = await getProjectSession(user.id, projectId);
  } catch (error) {
    if (error instanceof ProjectSessionError && error.status === 404) {
      notFound();
    }
    throw error;
  }

  // Record last opened timestamp strictly scoped to this owner
  await prisma.project
    .updateMany({
      where: { id: projectSession.id, userId: user.id },
      data: { lastOpenedAt: new Date() },
    })
    .catch(() => {});

  return (
    <ProjectWorkspaceShell
      user={{
        name: user.name,
        email: user.email,
        image: user.image,
        username: user.username,
        primaryUseCase: user.primaryUseCase,
        emailVerified: user.emailVerified,
      }}
      project={projectSession.legacyProject}
      session={projectSession}
    />
  );
}

export default function ProjectWorkspacePage({ params }: ProjectPageProps) {
  return (
    <Suspense fallback={<ProjectWorkspaceSkeleton />}>
      <ProjectWorkspaceContent params={params} />
    </Suspense>
  );
}
