"use client";

import { AlertCircle, FolderOpen } from "lucide-react";
import { ProjectCard } from "@/components/workspace/project-card";
import { RecentProjectsSkeleton } from "@/components/skeletons";
import type { ProjectDTO } from "@/lib/project-types";

interface RecentProjectsProps {
  projects: ProjectDTO[];
  loading?: boolean;
  error?: string | null;
  deletingId?: string | null;
  onRetry?: () => void;
  onEdit?: (project: ProjectDTO) => void;
  onDelete?: (projectId: string) => void;
}

export function RecentProjects({
  projects,
  loading = false,
  error = null,
  deletingId = null,
  onRetry,
  onEdit,
  onDelete,
}: RecentProjectsProps) {
  return (
    <section aria-labelledby="recent-projects-heading" className="space-y-4">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2
            id="recent-projects-heading"
            className="text-[18px] font-semibold tracking-[-0.015em] text-[#111110]"
          >
            Recent Projects
          </h2>
          <p className="mt-0.5 text-[13px] text-[#5c5b55]">
            {projects.length === 0
              ? "Projects you import, open, or create will appear here."
              : `${projects.length} ${projects.length === 1 ? "project" : "projects"} in your workspace.`}
          </p>
        </div>
      </div>

      {loading ? (
        <RecentProjectsSkeleton count={Math.max(3, projects.length || 3)} />
      ) : error ? (
        <div className="flex flex-col items-start justify-between gap-3 rounded-[20px] border border-[#f2d0cd] bg-[#fbeceb]/70 px-5 py-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5 text-[13.5px] text-[#8f2d27]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="rounded-full border border-[#e3b5b0] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#8f2d27] transition-colors hover:bg-[#faf9f6]"
            >
              Try again
            </button>
          )}
        </div>
      ) : projects.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[20px] border border-dashed border-[#d8d5cb] bg-[#f7f6f2]/60 px-6 py-12 text-center">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl border border-[#e8e6df] bg-white text-[#5c5b55]">
            <FolderOpen className="h-4.5 w-4.5" />
          </div>
          <p className="text-[14px] font-medium text-[#111110]">
            No projects yet
          </p>
          <p className="mt-1 max-w-sm text-[13px] text-[#5c5b55]">
            Choose one of the options above to import a GitHub repository, open
            a local folder, or start a new project.
          </p>
        </div>
      ) : (
        <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              onEdit={onEdit}
              onDelete={onDelete}
              deleting={deletingId === project.id}
            />
          ))}
        </div>
      )}
    </section>
  );
}
