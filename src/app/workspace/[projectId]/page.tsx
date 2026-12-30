import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireOnboardedUser } from "@/lib/session";
import { getUserProjectById } from "@/lib/projects";
import { prisma } from "@/lib/prisma";
import { ProjectWorkspaceShell } from "@/components/workspace/project-workspace-shell";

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
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#faf9f6] text-[#5c5b55]">
          <div className="flex flex-col items-center gap-3">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#e8e6df] border-t-[#111110]" />
            <span className="font-mono text-xs">Opening project...</span>
          </div>
        </div>
      }
    >
      <ProjectWorkspaceContent params={params} />
    </Suspense>
  );
}
