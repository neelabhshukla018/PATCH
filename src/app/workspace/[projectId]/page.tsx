import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireOnboardedUser } from "@/lib/session";
import { getUserProjectById } from "@/lib/projects";
import { prisma } from "@/lib/prisma";
import { ProjectWorkspaceShell } from "@/components/workspace/project-workspace-shell";
import { ProjectWorkspaceSkeleton } from "@/components/skeletons";

const uuidSchema = z.string().uuid();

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

  if (!uuidSchema.safeParse(projectId).success) {
    notFound();
  }

  const project = await getUserProjectById(user.id, projectId);
  if (!project) {
    notFound();
  }

  // Record last opened timestamp strictly scoped to this owner
  await prisma.project
    .updateMany({
      where: { id: project.id, userId: user.id },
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
      project={project}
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
