"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, Check, Loader2, Plus, X } from "lucide-react";
import { PROJECT_TEMPLATES } from "@/lib/project-templates";
import { PATCH_EASE } from "@/lib/motion";
import type { ProjectDTO, ProjectTemplateId } from "@/lib/project-types";

interface CreateProjectDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated: (project: ProjectDTO) => void;
}

export function CreateProjectDialog({
  open,
  onClose,
  onCreated,
}: CreateProjectDialogProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [template, setTemplate] = useState<ProjectTemplateId>("empty");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetAndClose = () => {
    if (submitting) return;
    setError(null);
    onClose();
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Please enter a project name.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "CREATED",
          name: trimmedName,
          description: description.trim() || undefined,
          template,
        }),
      });

      const data = (await response.json().catch(() => null)) as {
        project?: ProjectDTO;
        error?: string;
      } | null;

      if (!response.ok || !data?.project) {
        setError(data?.error || "Unable to create project. Please try again.");
        setSubmitting(false);
        return;
      }

      setName("");
      setDescription("");
      setTemplate("empty");
      setSubmitting(false);
      onCreated(data.project);
    } catch {
      setError("Network error while creating project. Please try again.");
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-project-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={resetAndClose}
            className="absolute inset-0 bg-[#111110]/35 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.2, ease: PATCH_EASE }}
            className="relative z-10 max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-[24px] border border-[#e8e6df] bg-white p-6 shadow-[0_28px_80px_-24px_rgba(17,17,16,0.28)] sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#ddf272] text-[#2b3407]">
                  <Plus className="h-4 w-4" />
                </div>
                <h2
                  id="create-project-title"
                  className="font-serif text-[28px] font-normal leading-tight tracking-[-0.02em] text-[#111110]"
                >
                  Create a new project
                </h2>
                <p className="mt-1 text-[13.5px] text-[#5c5b55]">
                  Initialize a project record and starter layout in your PATCH
                  workspace.
                </p>
              </div>
              <button
                type="button"
                onClick={resetAndClose}
                aria-label="Close dialog"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5c5b55] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-5">
              <div>
                <label
                  htmlFor="project-name-input"
                  className="mb-1.5 block text-[13px] font-medium text-[#111110]"
                >
                  Project name
                </label>
                <input
                  id="project-name-input"
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="my-app"
                  className="w-full rounded-xl border border-[#e4e2da] bg-[#faf9f6] px-3.5 py-2.5 text-[14px] text-[#111110] placeholder:text-[#8b8980] transition-colors focus:border-[#111110] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="project-description-input"
                  className="mb-1.5 block text-[13px] font-medium text-[#111110]"
                >
                  Description{" "}
                  <span className="font-normal text-[#8b8980]">(optional)</span>
                </label>
                <textarea
                  id="project-description-input"
                  rows={2}
                  maxLength={300}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What are you building?"
                  className="w-full resize-none rounded-xl border border-[#e4e2da] bg-[#faf9f6] px-3.5 py-2.5 text-[14px] text-[#111110] placeholder:text-[#8b8980] transition-colors focus:border-[#111110] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <span className="mb-2 block text-[13px] font-medium text-[#111110]">
                  Template
                </span>
                <div className="grid gap-2 sm:grid-cols-2">
                  {PROJECT_TEMPLATES.map((tpl) => {
                    const selected = template === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setTemplate(tpl.id)}
                        className={`flex items-start justify-between gap-2 rounded-2xl border p-3.5 text-left transition-all ${
                          selected
                            ? "border-[#111110] bg-[#faf9f6] shadow-[0_2px_8px_-4px_rgba(17,17,16,0.12)]"
                            : "border-[#e8e6df] bg-white hover:border-[#d5d2c8]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[13.5px] font-semibold text-[#111110]">
                              {tpl.label}
                            </span>
                          </div>
                          <p className="mt-1 text-[12px] leading-snug text-[#5c5b55]">
                            {tpl.description}
                          </p>
                          <p className="mt-1.5 font-mono text-[10.5px] text-[#8b8980]">
                            {tpl.primaryLanguage}
                            {tpl.packageManager ? ` · ${tpl.packageManager}` : ""}
                          </p>
                        </div>
                        <span
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                            selected
                              ? "border-[#111110] bg-[#111110] text-white"
                              : "border-[#d8d5cb] bg-white text-transparent"
                          }`}
                        >
                          <Check className="h-3 w-3" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-[#f2d0cd] bg-[#fbeceb] px-3.5 py-2.5 text-[13px] text-[#8f2d27]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex flex-col-reverse gap-2.5 border-t border-[#f0eee8] pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={resetAndClose}
                  disabled={submitting}
                  className="rounded-full border border-[#e4e2da] bg-white px-5 py-2.5 text-[13px] font-medium text-[#111110] transition-colors hover:bg-[#f3f2ed] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-[#111110] px-6 py-2.5 text-[13px] font-medium text-[#faf9f6] transition-colors hover:bg-[#262624] disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    <>
                      Create Project
                    </>
                  )}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
