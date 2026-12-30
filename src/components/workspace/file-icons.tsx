"use client";

import {
  File,
  FileText,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Lock,
  Settings,
  Terminal,
} from "lucide-react";

interface FileIconProps {
  name: string;
  className?: string;
}

interface FolderIconProps {
  name: string;
  open?: boolean;
  className?: string;
}

export function ExplorerFileIcon({ name, className = "h-3.5 w-3.5 shrink-0" }: FileIconProps) {
  const lower = name.toLowerCase();

  // Exact config / special filenames first
  if (lower.startsWith("next.config.")) {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <circle cx="8" cy="8" r="7" fill="#111110" />
        <path
          d="M5.6 11.2V4.8h1.1l4.1 5.4V4.8h1v6.4h-1.1L6.6 5.8v5.4h-1z"
          fill="#faf9f6"
        />
      </svg>
    );
  }

  if (lower.startsWith("postcss.config.")) {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <circle cx="8" cy="8" r="6.8" fill="#dd3a0a" fillOpacity="0.14" stroke="#dd3a0a" strokeWidth="1.2" />
        <path d="M5.4 10.6L8 4.4l2.6 6.2M6.2 8.7h3.6" fill="none" stroke="#dd3a0a" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (lower === "package.json" || lower === "package-lock.json") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <rect x="1.5" y="1.5" width="13" height="13" rx="2" fill="#cb3837" />
        <path d="M4.5 4.5h7v7H9.8V6.2H8v5.3H4.5v-7z" fill="#fff" />
      </svg>
    );
  }

  if (lower.startsWith("eslint.config.") || lower.startsWith(".eslintrc")) {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <polygon
          points="8,1.2 14,4.6 14,11.4 8,14.8 2,11.4 2,4.6"
          fill="#4b32c3"
        />
        <polygon
          points="8,4.6 11,6.3 11,9.7 8,11.4 5,9.7 5,6.3"
          fill="none"
          stroke="#fff"
          strokeWidth="1.2"
        />
      </svg>
    );
  }

  if (lower === ".gitignore" || lower === ".gitattributes") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <path
          d="M14.2 7.3L8.7 1.8a1 1 0 00-1.4 0L6 3.1l1.6 1.6a1.2 1.2 0 011.5 1.5l1.5 1.5a1.2 1.2 0 11-.7.7L8.5 7v3.9a1.2 1.2 0 11-1-.1V6.9a1.2 1.2 0 01-.6-1.5L5.3 3.8 1.8 7.3a1 1 0 000 1.4l5.5 5.5a1 1 0 001.4 0l5.5-5.5a1 1 0 000-1.4z"
          fill="#e25838"
        />
      </svg>
    );
  }

  if (lower === "readme.md" || lower.endsWith(".md") || lower.endsWith(".mdx")) {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <rect x="1" y="3" width="14" height="10" rx="1.8" fill="#42a5f5" fillOpacity="0.16" stroke="#2563eb" strokeWidth="1.1" />
        <path
          d="M3.5 10.5v-5h1.2l1.3 2 1.3-2h1.2v5H7.4V7.3L6 9.3l-1.4-2v3.2H3.5zm7.6 0L9.4 8.2h1.1V5.5h1.2v2.7h1.1l-1.7 2.3z"
          fill="#2563eb"
        />
      </svg>
    );
  }

  if (lower.startsWith(".env")) {
    return <Lock className={`${className} text-[#b58900]`} />;
  }

  if (lower.endsWith(".prisma") || lower === "prisma.config.ts") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <path
          d="M13.5 11.7L8.7 1.9a.7.7 0 00-1.3 0L2.5 10.6a.7.7 0 00.2.9l3.1 2.4a.8.8 0 00.8.1l6.4-1.5a.7.7 0 00.5-.8z"
          fill="none"
          stroke="#2d3748"
          strokeWidth="1.25"
          strokeLinejoin="round"
        />
        <path d="M8.1 2.6L6.6 13.7" stroke="#5a67d8" strokeWidth="1.2" />
      </svg>
    );
  }

  if (lower === "tsconfig.json" || lower === "jsconfig.json") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <rect x="1.5" y="1.5" width="13" height="13" rx="2" fill="#3178c6" />
        <text
          x="8"
          y="11"
          textAnchor="middle"
          fontSize="7"
          fontWeight="700"
          fill="#ffffff"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          TS
        </text>
      </svg>
    );
  }

  if (lower === "dockerfile" || lower.startsWith("docker-compose")) {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <rect x="3" y="6" width="2.2" height="2.2" fill="#2496ed" />
        <rect x="5.8" y="6" width="2.2" height="2.2" fill="#2496ed" />
        <rect x="8.6" y="6" width="2.2" height="2.2" fill="#2496ed" />
        <rect x="5.8" y="3.3" width="2.2" height="2.2" fill="#2496ed" />
        <path
          d="M1.5 9.2h11.3c.7 0 1.4-.4 1.7-1-.6 3.5-2.9 5.5-7 5.5-3.4 0-5.4-1.5-6-3.5z"
          fill="#2496ed"
        />
      </svg>
    );
  }

  // Extensions
  const dot = lower.lastIndexOf(".");
  const ext = dot !== -1 ? lower.slice(dot + 1) : "";

  if (ext === "tsx" || ext === "jsx") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <circle cx="8" cy="8" r="1.4" fill={ext === "tsx" ? "#2d9cdb" : "#eab308"} />
        <ellipse
          cx="8"
          cy="8"
          rx="6.2"
          ry="2.5"
          fill="none"
          stroke={ext === "tsx" ? "#2d9cdb" : "#eab308"}
          strokeWidth="1.05"
        />
        <ellipse
          cx="8"
          cy="8"
          rx="6.2"
          ry="2.5"
          fill="none"
          stroke={ext === "tsx" ? "#2d9cdb" : "#eab308"}
          strokeWidth="1.05"
          transform="rotate(60 8 8)"
        />
        <ellipse
          cx="8"
          cy="8"
          rx="6.2"
          ry="2.5"
          fill="none"
          stroke={ext === "tsx" ? "#2d9cdb" : "#eab308"}
          strokeWidth="1.05"
          transform="rotate(120 8 8)"
        />
      </svg>
    );
  }

  if (ext === "ts" || ext === "mts" || ext === "cts") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <rect x="1.5" y="1.5" width="13" height="13" rx="2" fill="#3178c6" />
        <text
          x="8"
          y="11"
          textAnchor="middle"
          fontSize="7"
          fontWeight="700"
          fill="#ffffff"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          TS
        </text>
      </svg>
    );
  }

  if (ext === "js" || ext === "mjs" || ext === "cjs") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <rect x="1.5" y="1.5" width="13" height="13" rx="2" fill="#f0d93c" />
        <text
          x="8"
          y="11"
          textAnchor="middle"
          fontSize="7"
          fontWeight="700"
          fill="#111110"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          JS
        </text>
      </svg>
    );
  }

  if (ext === "css" || ext === "scss" || ext === "sass") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <text
          x="8"
          y="12"
          textAnchor="middle"
          fontSize="12"
          fontWeight="700"
          fill="#3b82f6"
          fontFamily="ui-monospace, monospace"
        >
          #
        </text>
      </svg>
    );
  }

  if (ext === "json" || ext === "jsonc") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <text
          x="8"
          y="11.5"
          textAnchor="middle"
          fontSize="10.5"
          fontWeight="700"
          fill="#d99b1e"
          fontFamily="ui-monospace, monospace"
        >
          {"{}"}
        </text>
      </svg>
    );
  }

  if (ext === "sql") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <ellipse cx="8" cy="4" rx="5" ry="2" fill="#e07a3b" fillOpacity="0.25" stroke="#c96426" strokeWidth="1.1" />
        <path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4" fill="none" stroke="#c96426" strokeWidth="1.1" />
        <path d="M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" fill="none" stroke="#c96426" strokeWidth="1.1" />
      </svg>
    );
  }

  if (ext === "py") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <path d="M8 2c-2.2 0-2.5 1-2.5 2v1.5h3v.7H4.2C3 6.2 2 7 2 8.7c0 1.7.9 2.6 2.1 2.6H5v-1.6c0-1.1.9-2 2-2h3.2c.9 0 1.6-.7 1.6-1.6V4c0-1-1-2-3.8-2z" fill="#3776ab" />
        <path d="M8 14c2.2 0 2.5-1 2.5-2v-1.5h-3v-.7h4.3c1.2 0 2.2-.8 2.2-2.5 0-1.7-.9-2.6-2.1-2.6H11v1.6c0 1.1-.9 2-2 2H5.8c-.9 0-1.6.7-1.6 1.6V12c0 1 1 2 3.8 2z" fill="#ffd43b" />
      </svg>
    );
  }

  if (ext === "svg" || ext === "png" || ext === "jpg" || ext === "jpeg" || ext === "webp" || ext === "gif" || ext === "ico") {
    return <ImageIcon className={`${className} text-[#8b5cf6]`} />;
  }

  if (ext === "sh" || ext === "bash" || ext === "ps1") {
    return <Terminal className={`${className} text-[#16a34a]`} />;
  }

  if (ext === "toml" || ext === "yaml" || ext === "yml" || ext === "ini") {
    return <Settings className={`${className} text-[#6b7280]`} />;
  }

  if (ext === "txt") {
    return <FileText className={`${className} text-[#7c7a72]`} />;
  }

  return <File className={`${className} text-[#8b8980]`} />;
}

const FOLDER_COLOR_MAP: Record<string, string> = {
  src: "#4c8bf5",
  app: "#111110",
  components: "#2f9e44",
  lib: "#d99b1e",
  api: "#e25838",
  prisma: "#5a67d8",
  migrations: "#7c6be6",
  public: "#0ea5e9",
  data: "#eab308",
  auth: "#c96426",
  ui: "#8b5cf6",
  sections: "#14b8a6",
  layout: "#ec4899",
  workspace: "#4f7e21",
  ".vscode": "#3178c6",
  generated: "#8b8980",
  tests: "#22c55e",
};

export function ExplorerFolderIcon({
  name,
  open = false,
  className = "h-3.5 w-3.5 shrink-0",
}: FolderIconProps) {
  const color = FOLDER_COLOR_MAP[name.toLowerCase()] ?? "#8b8980";
  const Icon = open ? FolderOpen : Folder;
  return <Icon className={className} style={{ color }} />;
}

const LANGUAGE_FILE_MAP: Record<string, string> = {
  typescript: "file.ts",
  javascript: "file.js",
  python: "file.py",
  css: "file.css",
  scss: "file.scss",
  sass: "file.sass",
  sql: "file.sql",
  prisma: "schema.prisma",
  shell: "script.sh",
  bash: "script.sh",
  markdown: "README.md",
  json: "data.json",
  yaml: "config.yml",
  toml: "config.toml",
};

export function LanguageIcon({
  language,
  className = "h-3.5 w-3.5 shrink-0",
}: {
  language: string;
  className?: string;
}) {
  const key = language.trim().toLowerCase();

  if (key in LANGUAGE_FILE_MAP) {
    return <ExplorerFileIcon name={LANGUAGE_FILE_MAP[key]} className={className} />;
  }

  if (key === "next.js" || key === "nextjs" || key === "next") {
    return <ExplorerFileIcon name="next.config.ts" className={className} />;
  }

  if (key === "react" || key === "react.js" || key === "reactjs") {
    return <ExplorerFileIcon name="Component.tsx" className={className} />;
  }

  if (key === "tailwind" || key === "tailwindcss" || key === "tailwind css") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <path
          d="M8 3.6c-2 0-3.2 1-3.7 3 .7-1 1.6-1.3 2.7-1 .6.1 1 .6 1.5 1.1.8.8 1.7 1.7 3.5 1.7 2 0 3.2-1 3.7-3-.7 1-1.6 1.3-2.7 1-.6-.1-1-.6-1.5-1.1-.8-.8-1.7-1.7-3.5-1.7zM4.3 8.2c-2 0-3.2 1-3.7 3 .7-1 1.6-1.3 2.7-1 .6.1 1 .6 1.5 1.1.8.8 1.7 1.7 3.5 1.7 2 0 3.2-1 3.7-3-.7 1-1.6 1.3-2.7 1-.6-.1-1-.6-1.5-1.1-.8-.8-1.7-1.7-3.5-1.7z"
          fill="#06b6d4"
        />
      </svg>
    );
  }

  if (key === "vite" || key === "vitejs") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <path d="M14.2 3.1L8.4 13.5a.4.4 0 01-.7 0L1.8 3.1a.4.4 0 01.4-.6l5.8 1a.4.4 0 00.1 0l5.7-1a.4.4 0 01.4.6z" fill="#646cff" />
        <path d="M10.7 1.8L6.5 2.6a.2.2 0 00-.2.2l-.3 4.3a.2.2 0 00.2.2l1.2-.3a.2.2 0 01.3.2l-.4 1.8a.2.2 0 00.3.2l.7-.2a.2.2 0 01.3.2l-.6 2.8c0 .2.2.3.3.1l3.1-6.2a.2.2 0 00-.2-.3l-1.2.2a.2.2 0 01-.2-.3l.8-2.7a.2.2 0 00-.2-.2z" fill="#ffd62e" />
      </svg>
    );
  }

  if (key === "node" || key === "node.js" || key === "nodejs" || key === "express") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <polygon points="8,1.2 13.9,4.6 13.9,11.4 8,14.8 2.1,11.4 2.1,4.6" fill="#539e43" />
        <text x="8" y="10.4" textAnchor="middle" fontSize="6" fontWeight="700" fill="#fff" fontFamily="ui-sans-serif, system-ui, sans-serif">
          JS
        </text>
      </svg>
    );
  }

  if (key === "html") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <path d="M2.2 1.8h11.6l-1 11L8 14.2l-4.8-1.4-1-11z" fill="#e34f26" />
        <path d="M8 2.9v10l3.9-1.1.8-8.9H8z" fill="#ef652a" />
        <path d="M4.6 5.1h6.8l-.2 1.6H6.2l.1 1.5h4.7l-.4 3.4L8 12.4l-2.6-.8-.2-2h1.4l.1.9 1.3.4 1.3-.4.1-1.3H5l-.4-4.1z" fill="#fff" />
      </svg>
    );
  }

  if (key === "rust") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <circle cx="8" cy="8" r="6.8" fill="#111110" />
        <text x="8" y="10.8" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#fff" fontFamily="ui-sans-serif, system-ui, sans-serif">
          RS
        </text>
      </svg>
    );
  }

  if (key === "go") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <rect x="1.5" y="2.5" width="13" height="11" rx="2.5" fill="#00add8" />
        <text x="8" y="10.8" textAnchor="middle" fontSize="6.8" fontWeight="700" fill="#fff" fontFamily="ui-sans-serif, system-ui, sans-serif">
          GO
        </text>
      </svg>
    );
  }

  if (key === "java" || key === "kotlin") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <rect x="1.5" y="1.5" width="13" height="13" rx="2.5" fill={key === "kotlin" ? "#7f52ff" : "#ea2d2e"} />
        <text x="8" y="10.8" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#fff" fontFamily="ui-sans-serif, system-ui, sans-serif">
          {key === "kotlin" ? "KT" : "JV"}
        </text>
      </svg>
    );
  }

  if (key === "php") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <ellipse cx="8" cy="8" rx="7" ry="4.6" fill="#777bb4" />
        <text x="8" y="10" textAnchor="middle" fontSize="5.2" fontWeight="700" fill="#fff" fontFamily="ui-sans-serif, system-ui, sans-serif">
          PHP
        </text>
      </svg>
    );
  }

  if (key === "ruby") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <polygon points="4.2,2.5 11.8,2.5 14.5,6.2 8,13.8 1.5,6.2" fill="#cc342d" />
      </svg>
    );
  }

  if (key === "vue") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <polygon points="1.5,2.5 8,13.8 14.5,2.5 11.9,2.5 8,9.2 4.1,2.5" fill="#41b883" />
        <polygon points="4.1,2.5 8,9.2 11.9,2.5 9.6,2.5 8,5.3 6.4,2.5" fill="#35495e" />
      </svg>
    );
  }

  if (key === "svelte") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <circle cx="8" cy="8" r="6.8" fill="#ff3e00" />
        <text x="8" y="10.8" textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#fff" fontFamily="ui-sans-serif, system-ui, sans-serif">
          S
        </text>
      </svg>
    );
  }

  if (key === "astro") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <circle cx="8" cy="8" r="6.8" fill="#17191e" />
        <path d="M8 3.2l2.8 7.6-2.8-1.4-2.8 1.4L8 3.2z" fill="#ff5d01" />
      </svg>
    );
  }

  return <File className={`${className} text-[#8b8980]`} />;
}

export function PackageManagerIcon({
  manager,
  className = "h-3.5 w-3.5 shrink-0",
}: {
  manager: string;
  className?: string;
}) {
  const key = manager.trim().toLowerCase();

  if (key === "npm") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <rect x="1" y="1" width="14" height="14" rx="2" fill="#cb3837" />
        <path d="M3.8 3.8h8.4v8.4H9.9V6.1H8v6.1H3.8V3.8z" fill="#ffffff" />
      </svg>
    );
  }

  if (key === "pnpm") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <rect x="1.5" y="1.5" width="3.8" height="3.8" rx="0.5" fill="#f69220" />
        <rect x="6.1" y="1.5" width="3.8" height="3.8" rx="0.5" fill="#f69220" />
        <rect x="10.7" y="1.5" width="3.8" height="3.8" rx="0.5" fill="#f69220" />
        <rect x="6.1" y="6.1" width="3.8" height="3.8" rx="0.5" fill="#4e4e4e" />
        <rect x="10.7" y="6.1" width="3.8" height="3.8" rx="0.5" fill="#f69220" />
        <rect x="1.5" y="10.7" width="3.8" height="3.8" rx="0.5" fill="#4e4e4e" />
        <rect x="6.1" y="10.7" width="3.8" height="3.8" rx="0.5" fill="#4e4e4e" />
        <rect x="10.7" y="10.7" width="3.8" height="3.8" rx="0.5" fill="#4e4e4e" />
      </svg>
    );
  }

  if (key === "yarn") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <circle cx="8" cy="8" r="6.8" fill="#2c8ebb" />
        <path
          d="M5.2 10.6c1.2-.5 2.4-1.5 3.1-2.8.5-1 .6-2 .2-2.7-.3-.5-1-.6-1.4-.2-.4.4-.5 1-.2 1.6.4.8 1.5 1.7 2.8 2 .8.2 1.5.1 2.1-.2M4.8 7.8c1 .1 2.3.7 3.1 1.7.7.8 1.1 1.8 1.1 2.6"
          fill="none"
          stroke="#ffffff"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (key === "bun") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <ellipse cx="8" cy="9" rx="6.2" ry="5" fill="#fbf0df" stroke="#111110" strokeWidth="1.1" />
        <circle cx="6" cy="9.2" r="0.8" fill="#111110" />
        <circle cx="10" cy="9.2" r="0.8" fill="#111110" />
        <path d="M7.1 10.8c.5.4 1.3.4 1.8 0" fill="none" stroke="#e07a3b" strokeWidth="1" strokeLinecap="round" />
      </svg>
    );
  }

  if (key === "cargo" || key === "rust") {
    return <LanguageIcon language="rust" className={className} />;
  }

  if (key === "pip" || key === "poetry" || key === "uv") {
    return <LanguageIcon language="python" className={className} />;
  }

  return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
      <path
        d="M8 1.6l5.5 3.1v6.6L8 14.4l-5.5-3.1V4.7L8 1.6z"
        fill="#d97706"
        fillOpacity="0.18"
        stroke="#b45309"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <path d="M2.5 4.7L8 7.9l5.5-3.2M8 7.9v6.5" fill="none" stroke="#b45309" strokeWidth="1.1" />
    </svg>
  );
}
