"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { Folder, Plus } from "lucide-react";
import { GitHubIcon } from "@/components/auth/auth-icons";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import { WelcomeSection } from "@/components/workspace/welcome-section";
import { ProjectSourceCard } from "@/components/workspace/project-source-card";
import { RecentProjects } from "@/components/workspace/recent-projects";
import { CreateProjectDialog } from "@/components/workspace/create-project-dialog";
import { LocalProjectPicker } from "@/components/workspace/local-project-picker";
import { GitHubConnect } from "@/components/workspace/github-connect";
import { Footer } from "@/components/layout/footer";
import { CloudShader } from "@/components/ui/cloud-shader";
import { MatrixRain } from "@/components/ui/matrix-rain";
import type { WorkspaceUserSummary } from "@/components/workspace/user-profile-menu";
import type { ProjectDTO } from "@/lib/project-types";

interface WorkspaceDashboardProps {
  user: WorkspaceUserSummary;
  initialProjects: ProjectDTO[];
  githubCallbackStatus?: string | null;
}

const GITHUB_CALLBACK_MESSAGES: Record<string, string> = {
  connected: "GitHub App authorized. Select a repository below to import.",
  pending_approval:
    "Installation requested. An organization owner must approve access before repositories appear.",
  not_configured:
    "GitHub App environment variables are not configured yet on this server.",
  invalid_state:
    "GitHub authorization state could not be verified. Please try connecting again.",
  missing_installation:
    "GitHub did not return an installation ID. Please try again.",
  account_mismatch:
    "That GitHub App installation belongs to a different GitHub account than the one linked to your PATCH profile.",
  error:
    "Something went wrong while completing GitHub authorization. Please try again.",
};

export function WorkspaceDashboard({
  user,
  initialProjects,
  githubCallbackStatus = null,
}: WorkspaceDashboardProps) {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectDTO[]>(initialProjects);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [githubOpen, setGithubOpen] = useState(Boolean(githubCallbackStatus));
  const [localOpen, setLocalOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const displayName = user.name || user.email.split("@")[0];
  const isReturningUser = projects.length > 0;
  const githubStatusMessage = githubCallbackStatus
    ? GITHUB_CALLBACK_MESSAGES[githubCallbackStatus] ?? null
    : null;

  const refreshProjects = useCallback(async () => {
    setLoadingProjects(true);
    setProjectsError(null);
    try {
      const response = await fetch("/api/projects", { cache: "no-store" });
      const data = (await response.json().catch(() => null)) as {
        projects?: ProjectDTO[];
        error?: string;
      } | null;
      if (!response.ok) {
        throw new Error(data?.error || "Unable to load projects.");
      }
      setProjects(data?.projects ?? []);
    } catch (err) {
      setProjectsError(
        err instanceof Error ? err.message : "Unable to load projects."
      );
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  const handleProjectAdded = (project: ProjectDTO, navigate = true) => {
    setProjects((prev) => {
      const filtered = prev.filter((item) => item.id !== project.id);
      return [project, ...filtered];
    });
    if (navigate) {
      router.push(`/workspace/${project.id}`);
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    setDeletingId(projectId);
    setProjectsError(null);
    try {
      const response = await fetch(`/api/projects/${projectId}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(data?.error || "Unable to remove project.");
      }
      setProjects((prev) => prev.filter((project) => project.id !== projectId));
    } catch (err) {
      setProjectsError(
        err instanceof Error ? err.message : "Unable to remove project."
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col bg-[#faf9f6] text-[#111110]">
      {/* Blended Cloud Shader + Matrix Rain background starting from navbar */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <CloudShader
          className="h-full min-h-0 w-full opacity-95"
          speed={0.55}
          count={6}
          cloudColor="#f2eee6"
          skyTopColor="#5b8ec4"
          skyBottomColor="#a8cde9"
        />
        <MatrixRain
          className="opacity-[0.22] mix-blend-multiply"
          color="#2e5920"
          headColor="#1f2918"
          backgroundColor="rgba(250, 249, 246, 0.16)"
          fontSize={14}
          speed={0.65}
        />
        {/* Subtle depth veil keeping typography crisp without washing out the sky */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_78%_68%_at_50%_42%,rgba(250,249,246,0.34),rgba(250,249,246,0.08)_70%,rgba(25,38,52,0.12)_100%)]" />
        {/* Gentle bottom fade */}
        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-[#faf9f6]/35" />
      </div>

      <WorkspaceHeader user={user} sectionLabel="Workspace" transparent />

      <main className="relative z-10 mx-auto w-full max-w-6xl flex-1 space-y-7 px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
        <WelcomeSection
          displayName={displayName}
          isReturningUser={isReturningUser}
        />

        {isReturningUser ? (
          <>
            {/* Returning user: Quick actions bar + Recent Projects prominently */}
            <section className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex items-center gap-2 rounded-full bg-[#111110] px-5 py-2.5 text-[13px] font-medium text-[#faf9f6] shadow-[0_8px_20px_-10px_rgba(17,17,16,0.45)] transition-colors hover:bg-[#262624]"
              >
                <Plus className="h-3.5 w-3.5" />
                Create New Project
              </button>
              <button
                type="button"
                onClick={() => setGithubOpen(true)}
                className="inline-flex items-center gap-2 rounded-full border border-[#e4e2da] bg-white px-4 py-2.5 text-[13px] font-medium text-[#111110] pill-shadow transition-colors hover:border-[#d3d0c6] hover:bg-[#f7f6f2]"
              >
                <GitHubIcon className="h-3.5 w-3.5" />
                Connect GitHub
              </button>
              <button
                type="button"
                onClick={() => setLocalOpen(true)}
                className="inline-flex items-center gap-2 rounded-full border border-[#e4e2da] bg-white px-4 py-2.5 text-[13px] font-medium text-[#111110] pill-shadow transition-colors hover:border-[#d3d0c6] hover:bg-[#f7f6f2]"
              >
                <Folder className="h-3.5 w-3.5 text-[#5c5b55]" />
                Open Local Project
              </button>
            </section>

            <RecentProjects
              projects={projects}
              loading={loadingProjects}
              error={projectsError}
              deletingId={deletingId}
              onRetry={() => void refreshProjects()}
              onDelete={(id) => void handleDeleteProject(id)}
            />
          </>
        ) : (
          <>
            {/* First-time user: 3 spacious project setup options */}
            <section
              aria-label="Project setup options"
              className="grid gap-4 md:grid-cols-3 md:gap-5"
            >
              <ProjectSourceCard
                icon={<GitHubIcon className="h-5 w-5" />}
                iconBgClass="bg-[#111110] text-[#faf9f6]"
                title="Connect GitHub"
                description="Import an existing repository and start working on your code with PATCH."
                accessNote="Read-only GitHub App access scoped only to the repositories you choose."
                actionLabel="Connect GitHub"
                onAction={() => setGithubOpen(true)}
                badge="Read-only"
                delay={0.04}
              />

              <ProjectSourceCard
                icon={<Folder className="h-5 w-5" />}
                iconBgClass="bg-[#c9bef7] text-[#25194d]"
                title="Open Local Project"
                description="Bring a project from your computer directly into PATCH."
                accessNote="You explicitly choose which folder to share in your browser."
                actionLabel="Open Folder"
                onAction={() => setLocalOpen(true)}
                delay={0.09}
              />

              <ProjectSourceCard
                icon={<Plus className="h-5 w-5" />}
                iconBgClass="bg-[#ddf272] text-[#2b3407]"
                title="Create New Project"
                description="Start from scratch and build something new with PATCH."
                accessNote="Pick a clean starter template and initialize your workspace immediately."
                actionLabel="Create Project"
                onAction={() => setCreateOpen(true)}
                delay={0.14}
              />
            </section>

            <RecentProjects
              projects={projects}
              loading={loadingProjects}
              error={projectsError}
              onRetry={() => void refreshProjects()}
            />
          </>
        )}
      </main>

      <div className="relative z-10 mt-12">
        <Footer />
      </div>

      <GitHubConnect
        open={githubOpen}
        onClose={() => setGithubOpen(false)}
        initialStatusMessage={githubStatusMessage}
        onImported={(project) => handleProjectAdded(project, false)}
      />

      <LocalProjectPicker
        open={localOpen}
        onClose={() => setLocalOpen(false)}
        onCreated={(project) => {
          setLocalOpen(false);
          handleProjectAdded(project, true);
        }}
      />

      <CreateProjectDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(project) => {
          setCreateOpen(false);
          handleProjectAdded(project, true);
        }}
      />
    </div>
  );
}
