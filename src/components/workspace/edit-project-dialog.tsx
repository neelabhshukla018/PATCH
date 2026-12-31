"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, Check, Loader2, PencilLine, X } from "lucide-react";
import { MacTrafficLights } from "@/components/ui/mac-window-frame";
import { PATCH_EASE } from "@/lib/motion";
import type { ProjectDTO } from "@/lib/project-types";

interface EditProjectDialogProps {
  project: ProjectDTO | null;
  onClose: () => void;
  onUpdated: (project: ProjectDTO) => void;
}

export function EditProjectDialog({
  project,
  onClose,
  onUpdated,
}: EditProjectDialogProps) {
  return (
    <AnimatePresence>
      {project && (
        <EditProjectForm
          key={project.id}
          project={project}
          onClose={onClose}
          onUpdated={onUpdated}
        />
      )}
    </AnimatePresence>
  );
}

function EditProjectForm({
  project,
  onClose,
  onUpdated,
}: {
  project: ProjectDTO;
  onClose: () => void;
  onUpdated: (project: ProjectDTO) => void;
}) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [submitting, onClose]);

  const handleClose = () => {
    if (submitting) return;
    setError(null);
    onClose();
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    if (!trimmedName) {
      setError("Project name cannot be empty.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          description: trimmedDescription || null,
        }),
      });

      const data = (await response.json().catch(() => null)) as {
        project?: ProjectDTO;
        error?: string;
      } | null;

      if (!response.ok || !data?.project) {
        setError(data?.error || "Unable to update project. Please try again.");
        setSubmitting(false);
        return;
      }

      setSubmitting(false);
      onUpdated(data.project);
    } catch {
      setError("Network error while saving changes. Please try again.");
      setSubmitting(false);
    }
  };

  const hasChanges =
    name.trim() !== project.name ||
    description.trim() !== (project.description ?? "");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-project-title"
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={handleClose}
        className="absolute inset-0 bg-[#12161f]/42 backdrop-blur-[6px]"
      />

      <motion.div
        initial={{ opacity: 0, scale: 0.965, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.975, y: 8 }}
        transition={{ duration: 0.22, ease: PATCH_EASE }}
        className="relative z-10 w-full max-w-xl rounded-[24px] border border-white/75 bg-[#ebe9e1]/75 p-1.5 shadow-[0_36px_90px_-24px_rgba(17,17,16,0.38)] backdrop-blur-xl"
      >
        <div className="overflow-hidden rounded-[18px] border border-[#e3e0d7] bg-[#fdfcfa]">
          {/* macOS Title Bar */}
          <div className="flex h-11 items-center justify-between border-b border-[#e8e6df] bg-gradient-to-b from-[#f8f6f1] to-[#f1efe9] px-4">
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close window"
              className="flex items-center rounded-full py-1 focus:outline-none"
            >
              <MacTrafficLights size="md" />
            </button>
            <span className="rounded-full border border-[#e2dfd6] bg-white/85 px-3 py-0.5 font-mono text-[10.5px] font-medium text-[#4c4b45]">
              Project Details
            </span>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close dialog"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#5c5b55] transition-colors hover:bg-[#e7e4db] hover:text-[#111110]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)}>
            <div className="space-y-5 p-6 sm:p-7">
              <div className="flex items-start gap-3">
                <div className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#ddf272] text-[#2b3407]">
                  <PencilLine className="h-4 w-4" />
                </div>
                <div>
                  <h2
                    id="edit-project-title"
                    className="font-serif text-[30px] font-normal leading-none tracking-[-0.02em] text-[#111110]"
                  >
                    Rename{" "}
                    <span className="italic text-[#3b3a34]">project</span>
                  </h2>
                  <p className="mt-1.5 text-[13px] text-[#5c5b55]">
                    Update the display name and description for this PATCH
                    workspace.
                  </p>
                </div>
              </div>

              <div>
                <label
                  htmlFor="edit-project-name-input"
                  className="mb-1.5 block text-[12.5px] font-semibold text-[#111110]"
                >
                  Project name
                </label>
                <input
                  id="edit-project-name-input"
                  type="text"
                  required
                  autoFocus
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="my-app"
                  className="w-full rounded-xl border border-[#dedbd2] bg-white px-3.5 py-2.5 text-[14.5px] font-medium text-[#111110] transition-all focus:border-[#111110] focus:outline-none focus:ring-2 focus:ring-[#ddf272]/60"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="edit-project-description-input"
                    className="text-[12.5px] font-semibold text-[#111110]"
                  >
                    Description{" "}
                    <span className="font-normal text-[#8b8980]">
                      (optional)
                    </span>
                  </label>
                  <span className="font-mono text-[10.5px] text-[#8b8980]">
                    {description.length}/300
                  </span>
                </div>
                <textarea
                  id="edit-project-description-input"
                  rows={3}
                  maxLength={300}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What are you building?"
                  className="w-full resize-none rounded-xl border border-[#dedbd2] bg-white px-3.5 py-2.5 text-[13.5px] leading-relaxed text-[#111110] transition-all focus:border-[#111110] focus:outline-none focus:ring-2 focus:ring-[#ddf272]/60"
                />
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-[#f2d0cd] bg-[#fbeceb] px-3.5 py-2.5 text-[13px] text-[#8f2d27]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-[#e8e6df] bg-[#f7f5f0] px-6 py-4 sm:px-7">
              <button
                type="button"
                onClick={handleClose}
                disabled={submitting}
                className="rounded-full border border-[#dedbd2] bg-white px-5 py-2 text-[13px] font-medium text-[#111110] transition-colors hover:bg-[#efede6] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !hasChanges}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[#111110] px-6 py-2 text-[13px] font-medium text-[#faf9f6] transition-colors hover:bg-[#262624] disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Save Changes
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </motion.div>
    </div>
  );
}
