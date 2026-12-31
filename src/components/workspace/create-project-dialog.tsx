"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  Check,
  FileCode2,
  FlaskConical,
  Loader2,
  PencilLine,
  Plus,
  X,
} from "lucide-react";
import { MacTrafficLights } from "@/components/ui/mac-window-frame";
import {
  ExplorerFileIcon,
  ExplorerFolderIcon,
  LanguageIcon,
  PackageManagerIcon,
} from "@/components/workspace/file-icons";
import { PROJECT_TEMPLATES } from "@/lib/project-templates";
import { PATCH_EASE } from "@/lib/motion";
import type { ProjectDTO, ProjectTemplateId } from "@/lib/project-types";

interface CreateProjectDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated: (project: ProjectDTO) => void;
}

function TemplateLogo({
  templateId,
  className = "h-7 w-7",
}: {
  templateId: ProjectTemplateId;
  className?: string;
}) {
  switch (templateId) {
    case "nextjs":
      return (
        <svg
          viewBox="0 0 180 180"
          className={className}
          aria-hidden="true"
        >
          <mask
            id="patch-next-mask"
            style={{ maskType: "alpha" }}
            maskUnits="userSpaceOnUse"
            x="0"
            y="0"
            width="180"
            height="180"
          >
            <circle cx="90" cy="90" r="90" fill="#000000" />
          </mask>
          <g mask="url(#patch-next-mask)">
            <circle cx="90" cy="90" r="90" fill="#000000" />
            <path
              d="M149.508 157.52L69.142 54H54V125.97H66.1136V69.3836L139.999 164.845C143.333 162.614 146.509 160.165 149.508 157.52Z"
              fill="url(#patch-next-grad-a)"
            />
            <rect
              x="115"
              y="54"
              width="12"
              height="72"
              fill="url(#patch-next-grad-b)"
            />
          </g>
          <defs>
            <linearGradient
              id="patch-next-grad-a"
              x1="109"
              y1="116.5"
              x2="144.5"
              y2="160.5"
              gradientUnits="userSpaceOnUse"
            >
              <stop stopColor="#FFFFFF" />
              <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
            <linearGradient
              id="patch-next-grad-b"
              x1="121"
              y1="54"
              x2="120.799"
              y2="106.875"
              gradientUnits="userSpaceOnUse"
            >
              <stop stopColor="#FFFFFF" />
              <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
          </defs>
        </svg>
      );

    case "react-vite":
      return (
        <div className={`relative flex items-center justify-center ${className}`}>
          <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
            <circle cx="16" cy="16" r="2.6" fill="#087ea4" />
            <ellipse
              cx="16"
              cy="16"
              rx="12.5"
              ry="4.8"
              fill="none"
              stroke="#087ea4"
              strokeWidth="1.9"
            />
            <ellipse
              cx="16"
              cy="16"
              rx="12.5"
              ry="4.8"
              fill="none"
              stroke="#087ea4"
              strokeWidth="1.9"
              transform="rotate(60 16 16)"
            />
            <ellipse
              cx="16"
              cy="16"
              rx="12.5"
              ry="4.8"
              fill="none"
              stroke="#087ea4"
              strokeWidth="1.9"
              transform="rotate(120 16 16)"
            />
          </svg>
          <span
            aria-hidden="true"
            className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-white bg-white shadow-sm"
          >
            <LanguageIcon language="vite" className="h-3 w-3" />
          </span>
        </div>
      );

    case "nodejs":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <path
            d="M16 2.2l11.9 6.9v13.8L16 29.8 4.1 22.9V9.1L16 2.2z"
            fill="#539e43"
          />
          <path
            d="M16 4.5l9.9 5.7v11.5L16 27.5 6.1 21.7V10.2L16 4.5z"
            fill="none"
            stroke="#83cd29"
            strokeOpacity="0.45"
            strokeWidth="1.1"
          />
          <text
            x="16"
            y="19.6"
            textAnchor="middle"
            fontSize="10.2"
            fontWeight="800"
            fill="#ffffff"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
            letterSpacing="-0.5"
          >
            JS
          </text>
        </svg>
      );

    case "python":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <path
            d="M15.8 3.2c-4.4 0-4.9 1.9-4.9 3.9v2.8h5.7v1.1H7.9c-2.4 0-4.4 1.5-4.4 4.9 0 3.4 1.8 5.2 4.1 5.2h1.9v-3c0-2.1 1.7-3.9 4-3.9h6.2c1.7 0 3.1-1.3 3.1-3V7.1c0-1.9-1.9-3.9-7-3.9zm-2.8 2.4a1.1 1.1 0 110 2.2 1.1 1.1 0 010-2.2z"
            fill="#3776ab"
          />
          <path
            d="M16.2 28.8c4.4 0 4.9-1.9 4.9-3.9v-2.8h-5.7V21h8.7c2.4 0 4.4-1.5 4.4-4.9 0-3.4-1.8-5.2-4.1-5.2h-1.9v3c0 2.1-1.7 3.9-4 3.9h-6.2c-1.7 0-3.1 1.3-3.1 3v4.1c0 1.9 1.9 3.9 7 3.9zm2.8-2.4a1.1 1.1 0 110-2.2 1.1 1.1 0 010 2.2z"
            fill="#ffd43b"
          />
        </svg>
      );

    case "empty":
    default:
      return (
        <div
          className={`flex items-center justify-center rounded-xl border border-[#e2dfd6] bg-[#f6f4ee] text-[#111110] ${className}`}
        >
          <FileCode2 className="h-4.5 w-4.5 text-[#3f3e39]" strokeWidth={1.75} />
        </div>
      );
  }
}

function getTemplateTileClass(id: ProjectTemplateId, selected: boolean): string {
  if (!selected) {
    return "border-[#e6e4dc] bg-[#faf9f6] group-hover:bg-white";
  }
  switch (id) {
    case "nextjs":
      return "border-[#111110]/15 bg-white shadow-sm";
    case "react-vite":
      return "border-[#bae6fd] bg-[#f0f9ff] shadow-sm";
    case "nodejs":
      return "border-[#bbf7d0] bg-[#f0fdf4] shadow-sm";
    case "python":
      return "border-[#fde68a] bg-[#fefce8] shadow-sm";
    default:
      return "border-[#d8d5cb] bg-white shadow-sm";
  }
}

function getTemplateStackTags(id: ProjectTemplateId): string[] {
  switch (id) {
    case "nextjs":
      return ["TypeScript", "Tailwind CSS", "Vitest"];
    case "react-vite":
      return ["TypeScript", "Vite", "Vitest"];
    case "nodejs":
      return ["TypeScript", "ESM", "node:test"];
    case "python":
      return ["Python", "pytest", "src-layout"];
    default:
      return ["Markdown", "README.md"];
  }
}

function toSlugPreview(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function CreateProjectDialog({
  open,
  onClose,
  onCreated,
}: CreateProjectDialogProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [template, setTemplate] = useState<ProjectTemplateId>("nextjs");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeTemplate = useMemo(
    () =>
      PROJECT_TEMPLATES.find((tpl) => tpl.id === template) ??
      PROJECT_TEMPLATES[0],
    [template]
  );

  const previewNodes = useMemo(
    () => activeTemplate.fileTree.slice(0, 6),
    [activeTemplate]
  );

  const slugPreview = toSlugPreview(name);

  const resetAndClose = () => {
    if (submitting) return;
    setError(null);
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) {
        setError(null);
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, onClose]);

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
      setTemplate("nextjs");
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
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-project-title"
        >
          {/* Soft atmospheric macOS backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            onClick={resetAndClose}
            className="absolute inset-0 bg-[#12161f]/42 backdrop-blur-[6px]"
          />

          {/* Outer macOS window bezel */}
          <motion.div
            initial={{ opacity: 0, scale: 0.965, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.975, y: 10 }}
            transition={{ duration: 0.26, ease: PATCH_EASE }}
            className="relative z-10 w-full max-w-[1040px] rounded-[26px] border border-white/75 bg-[#ebe9e1]/75 p-1.5 shadow-[0_40px_110px_-24px_rgba(17,17,16,0.42),0_10px_30px_-10px_rgba(17,17,16,0.18)] backdrop-blur-xl sm:p-2"
          >
            {/* Inner macOS window */}
            <div className="flex max-h-[88vh] flex-col overflow-hidden rounded-[20px] border border-[#e3e0d7] bg-[#fdfcfa]">
              {/* macOS Title Bar */}
              <div className="flex h-11 shrink-0 items-center justify-between border-b border-[#e8e6df] bg-gradient-to-b from-[#f8f6f1] to-[#f1efe9] px-4">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={resetAndClose}
                    aria-label="Close window"
                    className="group/lights flex items-center rounded-full py-1 focus:outline-none"
                  >
                    <MacTrafficLights size="md" />
                  </button>
                </div>

                <div className="flex items-center gap-2 rounded-full border border-[#e2dfd6] bg-white/85 px-3 py-1 shadow-[0_1px_2px_rgba(17,17,16,0.04)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#b7d638]" />
                  <span className="font-mono text-[10.5px] font-medium tracking-[0.04em] text-[#4c4b45]">
                    PATCH — New Project
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <kbd className="hidden rounded-md border border-[#e0ddd4] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#7c7a72] sm:inline-block">
                    Esc
                  </kbd>
                  <button
                    type="button"
                    onClick={resetAndClose}
                    aria-label="Close dialog"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#5c5b55] transition-colors hover:bg-[#e7e4db] hover:text-[#111110]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Scrollable inner form body (fits without scroll on desktop) */}
              <form
                onSubmit={(e) => void handleSubmit(e)}
                className="flex min-h-0 flex-1 flex-col"
              >
                <div className="patch-scroll grid min-h-0 flex-1 gap-0 overflow-y-auto lg:grid-cols-[0.94fr_1.16fr]">
                  {/* LEFT PANE: Editorial Header + Details + Live Starter Preview */}
                  <div className="flex flex-col justify-between gap-6 border-b border-[#ece9e1] bg-[#faf9f5] p-6 sm:p-7 lg:border-b-0 lg:border-r lg:p-8">
                    <div>
                      <div className="flex items-center gap-3">
                        <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#ddf272] text-[#2b3407] shadow-[inset_0_0_0_1px_rgba(43,52,7,0.08)]">
                          <Plus className="h-4.5 w-4.5" strokeWidth={2.2} />
                        </div>
                        <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] text-[#7c7a72]">
                          Workspace Setup
                        </span>
                      </div>

                      <h2
                        id="create-project-title"
                        className="mt-4 font-serif text-[36px] font-normal leading-[1.04] tracking-[-0.025em] text-[#111110] sm:text-[42px]"
                      >
                        Create a{" "}
                        <span className="italic text-[#3b3a34]">
                          new project
                        </span>
                      </h2>
                      <p className="mt-2 text-[13.5px] leading-relaxed text-[#5c5b55]">
                        Name your workspace, pick a real starter stack, and jump
                        straight into coding.
                      </p>

                      <div className="mt-6 space-y-4">
                        <div>
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <label
                              htmlFor="project-name-input"
                              className="text-[12.5px] font-semibold tracking-[-0.01em] text-[#111110]"
                            >
                              Project name
                            </label>
                            {slugPreview && (
                              <span className="truncate font-mono text-[10.5px] text-[#7c7a72]">
                                pkg: {slugPreview}
                              </span>
                            )}
                          </div>
                          <input
                            id="project-name-input"
                            type="text"
                            required
                            autoFocus
                            maxLength={80}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="e.g. aurora-dashboard"
                            className="w-full rounded-xl border border-[#dedbd2] bg-white px-3.5 py-2.5 text-[14.5px] font-medium text-[#111110] shadow-[0_1px_2px_rgba(17,17,16,0.03)] placeholder:font-normal placeholder:text-[#9c998f] transition-all focus:border-[#111110] focus:outline-none focus:ring-2 focus:ring-[#ddf272]/60"
                          />
                        </div>

                        <div>
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <label
                              htmlFor="project-description-input"
                              className="text-[12.5px] font-semibold tracking-[-0.01em] text-[#111110]"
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
                            id="project-description-input"
                            rows={3}
                            maxLength={300}
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            placeholder="What are you building?"
                            className="w-full resize-none rounded-xl border border-[#dedbd2] bg-white px-3.5 py-2.5 text-[13.5px] leading-relaxed text-[#111110] shadow-[0_1px_2px_rgba(17,17,16,0.03)] placeholder:text-[#9c998f] transition-all focus:border-[#111110] focus:outline-none focus:ring-2 focus:ring-[#ddf272]/60"
                          />
                          <p className="mt-1.5 inline-flex items-center gap-1.5 text-[11.5px] text-[#7c7a72]">
                            <PencilLine className="h-3 w-3 shrink-0" />
                            You can rename this project and edit the description
                            anytime later.
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Live Starter Preview Card */}
                    <div className="rounded-2xl border border-[#e5e2d9] bg-white p-4 shadow-[0_6px_24px_-16px_rgba(17,17,16,0.16)]">
                      <div className="flex items-center justify-between gap-3 border-b border-[#f0eee8] pb-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#e8e6df] bg-[#faf9f6]">
                            <TemplateLogo
                              templateId={activeTemplate.id}
                              className="h-5 w-5"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-semibold text-[#111110]">
                              {name.trim() || activeTemplate.label}
                            </p>
                            <p className="truncate font-mono text-[10.5px] text-[#7c7a72]">
                              {activeTemplate.label} · v
                              {activeTemplate.templateVersion}
                            </p>
                          </div>
                        </div>

                        {activeTemplate.testRunner && (
                          <span className="hidden shrink-0 items-center gap-1 rounded-full border border-[#e8e6df] bg-[#faf9f6] px-2.5 py-0.5 font-mono text-[10px] text-[#5c5b55] sm:inline-flex">
                            <FlaskConical className="h-3 w-3 text-[#65a30d]" />
                            {activeTemplate.testRunner}
                          </span>
                        )}
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-1.5">
                        {previewNodes.map((node) => (
                          <div
                            key={node.path}
                            className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-[11.5px] text-[#3f3e39] transition-colors hover:bg-[#faf9f6]"
                          >
                            {node.type === "dir" ? (
                              <ExplorerFolderIcon
                                name={node.name}
                                className="h-3.5 w-3.5 shrink-0"
                              />
                            ) : (
                              <ExplorerFileIcon
                                name={node.name}
                                className="h-3.5 w-3.5 shrink-0"
                              />
                            )}
                            <span className="truncate font-mono text-[11px]">
                              {node.path}
                            </span>
                          </div>
                        ))}
                      </div>
                      {activeTemplate.fileTree.length > previewNodes.length && (
                        <p className="mt-2 px-2 font-mono text-[10px] text-[#8b8980]">
                          +{activeTemplate.fileTree.length - previewNodes.length}{" "}
                          more starter files ready on creation
                        </p>
                      )}
                    </div>
                  </div>

                  {/* RIGHT PANE: Template Gallery with Real Logos */}
                  <div className="flex flex-col justify-between bg-[#fdfcfa] p-6 sm:p-7 lg:p-8">
                    <div>
                      <div className="mb-4 flex items-end justify-between gap-4">
                        <div>
                          <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] text-[#7c7a72]">
                            Starter Templates
                          </span>
                          <h3 className="mt-1 font-serif text-[25px] font-normal leading-none tracking-[-0.02em] text-[#111110]">
                            Pick your stack
                          </h3>
                        </div>
                        <span className="rounded-full border border-[#e8e6df] bg-[#f6f4ee] px-2.5 py-1 font-mono text-[10.5px] text-[#5c5b55]">
                          {PROJECT_TEMPLATES.length} templates
                        </span>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        {PROJECT_TEMPLATES.map((tpl) => {
                          const selected = template === tpl.id;
                          const tags = getTemplateStackTags(tpl.id);
                          const spanFull =
                            tpl.id === "empty" &&
                            PROJECT_TEMPLATES.length % 2 === 1;

                          return (
                            <button
                              key={tpl.id}
                              type="button"
                              onClick={() => setTemplate(tpl.id)}
                              className={`group relative flex flex-col justify-between rounded-2xl border p-4 text-left transition-all duration-200 ${
                                spanFull ? "sm:col-span-2" : ""
                              } ${
                                selected
                                  ? "border-[#111110] bg-white shadow-[0_14px_32px_-20px_rgba(17,17,16,0.28)] ring-1 ring-[#111110]/5"
                                  : "border-[#e8e6df] bg-white/80 hover:border-[#cfccc2] hover:bg-white hover:shadow-[0_10px_24px_-18px_rgba(17,17,16,0.18)]"
                              }`}
                            >
                              <div>
                                <div className="flex items-start justify-between gap-3">
                                  <div
                                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-all ${getTemplateTileClass(
                                      tpl.id,
                                      selected
                                    )}`}
                                  >
                                    <TemplateLogo
                                      templateId={tpl.id}
                                      className="h-6 w-6"
                                    />
                                  </div>

                                  <span
                                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-all ${
                                      selected
                                        ? "border-[#111110] bg-[#111110] text-[#ddf272]"
                                        : "border-[#d8d5cb] bg-white text-transparent group-hover:border-[#b8b4a8]"
                                    }`}
                                  >
                                    <Check className="h-3 w-3" strokeWidth={3} />
                                  </span>
                                </div>

                                <div className="mt-3.5">
                                  <div className="flex items-center gap-2">
                                    <span className="text-[14.5px] font-semibold tracking-[-0.015em] text-[#111110]">
                                      {tpl.label}
                                    </span>
                                    {tpl.id === "nextjs" && (
                                      <span className="rounded-full bg-[#ddf272]/65 px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[#2b3407]">
                                        Popular
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-1 text-[12.5px] leading-[1.45] text-[#5c5b55]">
                                    {tpl.description}
                                  </p>
                                </div>
                              </div>

                              <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-[#f2f0ea] pt-3">
                                {tpl.packageManager && (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-[#eae7df] bg-[#faf9f6] px-2 py-0.5 font-mono text-[10px] text-[#3f3e39]">
                                    <PackageManagerIcon
                                      manager={tpl.packageManager}
                                      className="h-3 w-3 shrink-0"
                                    />
                                    {tpl.packageManager}
                                  </span>
                                )}
                                {tags.slice(0, 2).map((tag) => (
                                  <span
                                    key={tag}
                                    className="inline-flex items-center gap-1 rounded-md border border-[#eae7df] bg-[#faf9f6] px-2 py-0.5 font-mono text-[10px] text-[#5c5b55]"
                                  >
                                    <LanguageIcon
                                      language={tag}
                                      className="h-3 w-3 shrink-0"
                                    />
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {error && (
                      <div className="mt-4 flex items-start gap-2 rounded-xl border border-[#f2d0cd] bg-[#fbeceb] px-3.5 py-2.5 text-[13px] text-[#8f2d27]">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{error}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Sticky macOS-style Footer Action Bar */}
                <div className="flex shrink-0 flex-col-reverse gap-3 border-t border-[#e8e6df] bg-[#f7f5f0] px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7 lg:px-8">
                  <div className="flex items-center gap-2.5 text-[12.5px] text-[#5c5b55]">
                    <TemplateLogo
                      templateId={activeTemplate.id}
                      className="h-4.5 w-4.5 shrink-0"
                    />
                    <span className="truncate">
                      Selected:{" "}
                      <strong className="font-semibold text-[#111110]">
                        {activeTemplate.label}
                      </strong>
                      {activeTemplate.packageManager
                        ? ` · ${activeTemplate.packageManager}`
                        : ""}
                    </span>
                  </div>

                  <div className="flex items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={resetAndClose}
                      disabled={submitting}
                      className="rounded-full border border-[#dedbd2] bg-white px-5 py-2.5 text-[13px] font-medium text-[#111110] transition-colors hover:bg-[#efede6] disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex items-center justify-center gap-2 rounded-full bg-[#111110] px-6 py-2.5 text-[13px] font-medium text-[#faf9f6] shadow-[0_6px_16px_-6px_rgba(17,17,16,0.45)] transition-all hover:bg-[#262624] disabled:opacity-60"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Creating...
                        </>
                      ) : (
                        <>
                          Create Project
                          <ArrowRight className="h-3.5 w-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
