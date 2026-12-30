"use client";

import { AlertCircle, FolderOpen, Loader2 } from "lucide-react";
import { ProjectCard } from "@/components/workspace/project-card";
import type { ProjectDTO } from "@/lib/project-types";

interface RecentProjectsProps {
  projects: ProjectDTO[];
  loading?: boolean;
  error?: string | null;
  deletingId?: string | null;
  onRetry?: () => void;
  onDelete?: (projectId: string) => void;
}

export function RecentProjects({
  projects,
  loading = false,
  error = null,
  deletingId = null,
  onRetry,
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
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-[196px] animate-pulse rounded-[20px] border border-[#e8e6df] bg-white p-5"
            >
              <div className="flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#8b8980]" />
                <div className="h-3 w-20 rounded-full bg-[#f3f2ed]" />
              </div>
              <div className="mt-4 h-5 w-40 rounded-md bg-[#f3f2ed]" />
              <div className="mt-3 h-3 w-full rounded-md bg-[#faf9f6]" />
              <div className="mt-2 h-3 w-2/3 rounded-md bg-[#faf9f6]" />
            </div>
          ))}
        </div>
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
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              onDelete={onDelete}
              deleting={deletingId === project.id}
            />
          ))}
        </div>
      )}
    </section>
  );
}
