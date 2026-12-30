export type DocBlock =
  | { type: "p"; text: string }
  | { type: "h2"; id: string; text: string }
  | { type: "h3"; id: string; text: string }
  | {
      type: "code";
      language: string;
      filename?: string;
      code: string;
      highlightLines?: number[];
    }
  | {
      type: "callout";
      tone: "lime" | "lavender" | "peach" | "neutral";
      title: string;
      text: string;
    }
  | {
      type: "list";
      items: Array<{ title?: string; text: string }>;
    }
  | {
      type: "steps";
      items: Array<{ title: string; text: string; code?: string }>;
    }
  | {
      type: "table";
      headers: string[];
      rows: string[][];
    }
  | {
      type: "cards";
      items: Array<{
        title: string;
        description: string;
        href?: string;
        meta?: string;
      }>;
    }
  | {
      type: "contact";
      channels: Array<{
        label: string;
        value: string;
        description: string;
        copyable?: boolean;
        href?: string;
      }>;
    };

export interface DocPage {
  slug: string;
  folderId: string;
  title: string;
  shortTitle: string;
  summary: string;
  readTime: string;
  updated: string;
  status?: {
    label: string;
    detail: string;
    tone: "lime" | "lavender" | "peach";
  };
  blocks: DocBlock[];
}

export interface DocFolder {
  id: string;
  title: string;
  description: string;
  icon: "rocket" | "layers" | "code" | "shield" | "message";
  pages: DocPage[];
}

export const DOC_FOLDERS: DocFolder[] = [
  {
    id: "getting-started",
    title: "Getting Started",
    description: "Start using PATCH in minutes",
    icon: "rocket",
    pages: [
      {
        slug: "overview",
        folderId: "getting-started",
        title: "Overview",
        shortTitle: "Overview",
        summary:
          "Meet PATCH — a calm, focused coding workspace designed to help you understand repositories, review clean diffs, and ship verified fixes.",
        readTime: "3 min read",
        updated: "Dec 2026",
        status: {
          label: "V.1.0",
          detail: "PATCH Workspace · Ready for GitHub and local projects",
          tone: "lime",
        },
        blocks: [
          {
            type: "p",
            text: "Modern codebases move quickly, yet most developer tools add clutter instead of clarity. PATCH brings project browsing, contextual understanding, and readable diff reviews into one focused space.",
          },
          { type: "h2", id: "what-patch-does", text: "What PATCH does" },
          {
            type: "cards",
            items: [
              {
                title: "Connect Repositories",
                description:
                  "Import repositories directly from GitHub or open a local project folder from your computer.",
                href: "/docs/connecting-github",
                meta: "Start",
              },
              {
                title: "Focused Workspace",
                description:
                  "Keep every project neatly organized with recent activity, branch details, and quick switching.",
                href: "/docs/workspace",
                meta: "Core",
              },
              {
                title: "Clear Diff Review",
                description:
                  "Read additions and removals side by side in a calm, high-contrast layout before approving changes.",
                href: "/docs/diff-review",
                meta: "Review",
              },
              {
                title: "Privacy & Security",
                description:
                  "Your account and connected projects stay strictly private with protected sessions and explicit control.",
                href: "/docs/security",
                meta: "Trust",
              },
            ],
          },
          { type: "h2", id: "who-it-is-for", text: "Who PATCH is built for" },
          {
            type: "list",
            items: [
              {
                title: "Solo builders",
                text: "Explore unfamiliar files and verify updates cleanly without juggling multiple cluttered tabs.",
              },
              {
                title: "Product engineers",
                text: "Review multi-file edits calmly with exact line context and clear approval gates.",
              },
              {
                title: "Teams",
                text: "Keep repository access tidy using fine-grained GitHub App permissions.",
              },
            ],
          },
          {
            type: "callout",
            tone: "neutral",
            title: "Tip: Follow the reading thread",
            text: "As you move between folders and pages in the left sidebar, the animated thread highlights exactly where you are inside the documentation.",
          },
        ],
      },
      {
        slug: "quick-start",
        folderId: "getting-started",
        title: "Quick Start",
        shortTitle: "Quick Start",
        summary:
          "Create your account and open your first project inside PATCH in just a few simple steps.",
        readTime: "2 min read",
        updated: "Dec 2026",
        status: {
          label: "Guide",
          detail: "No setup or API keys required to get started",
          tone: "lime",
        },
        blocks: [
          {
            type: "p",
            text: "Getting started with PATCH takes less than two minutes. Just sign in on the website, complete your short profile setup, and connect a project.",
          },
          { type: "h2", id: "steps-to-start", text: "Start in four steps" },
          {
            type: "steps",
            items: [
              {
                title: "Create your account",
                text: "Click Sign Up on the homepage or Docs header. Sign in with your email (using a one-time verification code) or with Google/GitHub.",
              },
              {
                title: "Complete onboarding",
                text: "Add your display name, optional username, and select how you plan to use PATCH so your workspace feels tailored from day one.",
              },
              {
                title: "Connect a project",
                text: "From your Workspace dashboard, import a repository from GitHub, select a local folder from your device, or pick a starter template.",
              },
              {
                title: "Explore and review",
                text: "Open any project to browse files, inspect code cleanly, and review changes with calm, readable diffs.",
              },
            ],
          },
          {
            type: "callout",
            tone: "neutral",
            title: "Everything stays under your control",
            text: "PATCH never modifies your repositories silently. You choose which projects to connect and which changes to keep.",
          },
        ],
      },
      {
        slug: "how-it-works",
        folderId: "getting-started",
        title: "How PATCH Works",
        shortTitle: "How it works",
        summary:
          "A clear look at the four-stage workflow behind PATCH: connect, inspect, patch, and verify.",
        readTime: "3 min read",
        updated: "Dec 2026",
        blocks: [
          {
            type: "p",
            text: "Every workflow inside PATCH follows a predictable four-stage loop designed to keep your codebase readable and your changes intentional.",
          },
          { type: "h2", id: "four-stages", text: "The four-stage loop" },
          {
            type: "table",
            headers: ["Stage", "What happens", "Your control"],
            rows: [
              [
                "1. Connect",
                "Import a GitHub repository or select a local project folder.",
                "Choose exact repos & folders",
              ],
              [
                "2. Inspect",
                "Browse file trees, open files, and locate relevant code.",
                "Read-only exploration by default",
              ],
              [
                "3. Patch",
                "Draft focused, minimal edits inside a clear diff preview.",
                "Review every added & removed line",
              ],
              [
                "4. Verify",
                "Confirm the result looks right before applying updates.",
                "Nothing changes without approval",
              ],
            ],
          },
          { type: "h2", id: "why-calm-matters", text: "Designed for clarity" },
          {
            type: "p",
            text: "Rather than overwhelming you with dense dashboards, PATCH surfaces only the files, diffs, and context relevant to the task in front of you.",
          },
        ],
      },
    ],
  },
  {
    id: "workspace-guide",
    title: "Using the Workspace",
    description: "Manage projects, repos & diffs",
    icon: "layers",
    pages: [
      {
        slug: "workspace",
        folderId: "workspace-guide",
        title: "Workspace & Projects",
        shortTitle: "Workspace",
        summary:
          "Organize your projects, jump back into recently opened work, and switch sources effortlessly.",
        readTime: "3 min read",
        updated: "Dec 2026",
        blocks: [
          {
            type: "p",
            text: "Your Workspace dashboard is home base for every project you open inside PATCH. Recently used projects stay right at the top so you can pick up where you left off.",
          },
          { type: "h2", id: "project-sources", text: "Project sources" },
          {
            type: "list",
            items: [
              {
                title: "GitHub Repositories",
                text: "Connect repositories you grant access to and pick the exact branch you want to work on.",
              },
              {
                title: "Local Project Folders",
                text: "Open folders directly from your machine to inspect files quickly with automatic skipping of heavy folders like node_modules.",
              },
              {
                title: "Starter Templates",
                text: "Try PATCH immediately with a sample project without linking any external repository.",
              },
            ],
          },
          { type: "h2", id: "managing-projects", text: "Managing projects" },
          {
            type: "p",
            text: "Click any project card to enter its focused workspace. You can return to the dashboard anytime using the PATCH logo or open this documentation from the top Docs link.",
          },
        ],
      },
      {
        slug: "connecting-github",
        folderId: "workspace-guide",
        title: "Connecting GitHub",
        shortTitle: "Connecting GitHub",
        summary:
          "Link your GitHub account safely and choose only the specific repositories you want PATCH to access.",
        readTime: "3 min read",
        updated: "Dec 2026",
        blocks: [
          {
            type: "p",
            text: "PATCH connects with GitHub using repository-level permissions so you decide exactly which repositories are visible inside your workspace.",
          },
          { type: "h2", id: "how-to-connect", text: "How to link a repository" },
          {
            type: "steps",
            items: [
              {
                title: "Open your Workspace",
                text: "Sign in and head to your Workspace dashboard.",
              },
              {
                title: "Choose GitHub as the source",
                text: "Select the GitHub option when adding or importing a project.",
              },
              {
                title: "Approve repository access",
                text: "On GitHub, select either all repositories or only the specific repositories you want to connect.",
              },
              {
                title: "Pick a branch and open",
                text: "Return to PATCH, select your repository and branch, and open it in your workspace.",
              },
            ],
          },
          { type: "h2", id: "disconnecting", text: "Revoking access" },
          {
            type: "p",
            text: "You can change repository permissions or uninstall the GitHub App at any time directly from your GitHub account settings.",
          },
        ],
      },
      {
        slug: "local-folders",
        folderId: "workspace-guide",
        title: "Opening Local Folders",
        shortTitle: "Local Folders",
        summary:
          "Work with projects stored on your computer while keeping browsing fast and focused on source files.",
        readTime: "2 min read",
        updated: "Dec 2026",
        blocks: [
          {
            type: "p",
            text: "When you open a local folder in PATCH, your file tree stays clean and responsive. Generated folders and large dependency caches are ignored automatically so you can focus on real source code.",
          },
          { type: "h2", id: "skipped-folders", text: "Folders skipped automatically" },
          {
            type: "list",
            items: [
              { title: "Dependencies", text: "`node_modules` and package caches." },
              { title: "Build outputs", text: "`.next`, `dist`, `build`, and `coverage`." },
              { title: "Version internals", text: "Internal `.git` metadata files." },
            ],
          },
          {
            type: "callout",
            tone: "neutral",
            title: "Stay focused on your code",
            text: "Only files inside the project folder you choose are browsed inside that workspace.",
          },
        ],
      },
      {
        slug: "diff-review",
        folderId: "workspace-guide",
        title: "Diff Review Guide",
        shortTitle: "Diff Review",
        summary:
          "Read proposed code changes clearly, spot additions and deletions fast, and approve edits with confidence.",
        readTime: "3 min read",
        updated: "Dec 2026",
        blocks: [
          {
            type: "p",
            text: "PATCH presents code changes in a clean, readable layout designed for long review sessions without visual fatigue.",
          },
          { type: "h2", id: "reading-diffs", text: "Reading diffs comfortably" },
          {
            type: "list",
            items: [
              { title: "Added lines", text: "Clearly marked so new logic stands out from untouched context." },
              { title: "Removed lines", text: "Highlighted softly so you can confirm nothing important was dropped." },
              { title: "Line numbers", text: "Monospace alignment lets you track exact positions across edits." },
            ],
          },
          { type: "h2", id: "review-tips", text: "Tips for faster reviews" },
          {
            type: "list",
            items: [
              { title: "Keep changes focused", text: "Review one logical update at a time for easier verification." },
              { title: "Check imports and edge cases", text: "Confirm newly added helpers and empty states are handled." },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "tips-shortcuts",
    title: "Tips & Shortcuts",
    description: "Work faster inside PATCH",
    icon: "code",
    pages: [
      {
        slug: "keyboard-shortcuts",
        folderId: "tips-shortcuts",
        title: "Keyboard Shortcuts",
        shortTitle: "Shortcuts",
        summary:
          "Handy keyboard shortcuts to filter documentation and move smoothly across PATCH.",
        readTime: "2 min read",
        updated: "Dec 2026",
        blocks: [
          { type: "h2", id: "docs-shortcuts", text: "Documentation shortcuts" },
          {
            type: "table",
            headers: ["Shortcut", "Action"],
            rows: [
              ["/", "Jump straight to the Filter docs search bar."],
              ["Tab", "Move between sidebar folders, links, and Copy buttons."],
              ["Enter", "Open the focused page or toggle the selected folder."],
            ],
          },
          {
            type: "callout",
            tone: "neutral",
            title: "One-click copy",
            text: "Every code example and contact address inside these docs includes a Copy button so you can grab it instantly.",
          },
        ],
      },
      {
        slug: "best-practices",
        folderId: "tips-shortcuts",
        title: "Best Practices",
        shortTitle: "Best Practices",
        summary:
          "Simple habits that help you get the cleanest results from your PATCH workspace.",
        readTime: "2 min read",
        updated: "Dec 2026",
        blocks: [
          {
            type: "list",
            items: [
              {
                title: "Name projects clearly",
                text: "Use recognizable names so your recent projects list stays easy to scan.",
              },
              {
                title: "Review one change at a time",
                text: "Smaller, focused diffs are faster to understand and safer to ship.",
              },
              {
                title: "Keep branches organized",
                text: "When working with GitHub imports, select the exact branch you intend to inspect.",
              },
              {
                title: "Verify your email promptly",
                text: "Email verification codes expire after 5 minutes for your security — simply request a fresh one if needed.",
              },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "security-legal",
    title: "Security & Legal",
    description: "Policies, privacy, and terms",
    icon: "shield",
    pages: [
      {
        slug: "security",
        folderId: "security-legal",
        title: "Security Overview",
        shortTitle: "Security",
        summary:
          "How PATCH protects your account, sessions, and connected projects.",
        readTime: "3 min read",
        updated: "Dec 2026",
        blocks: [
          {
            type: "p",
            text: "Security and privacy are built into every layer of PATCH. Your projects and account information are accessible only to your signed-in session.",
          },
          { type: "h2", id: "how-we-protect", text: "How your account is protected" },
          {
            type: "list",
            items: [
              { title: "Private workspaces", text: "Each project is strictly scoped to your account so no one else can view or modify it." },
              { title: "Short-lived sign-in codes", text: "One-time email verification codes are hashed and expire automatically after 5 minutes." },
              { title: "Protected sessions", text: "Sessions are stored securely and invalidated immediately when you sign out." },
              { title: "Explicit permissions", text: "GitHub access uses only the repositories you specifically grant." },
            ],
          },
        ],
      },
      {
        slug: "privacy-policy",
        folderId: "security-legal",
        title: "Privacy Policy",
        shortTitle: "Privacy Policy",
        summary:
          "What information PATCH collects, why we need it, and how you stay in control.",
        readTime: "3 min read",
        updated: "Dec 2026",
        blocks: [
          {
            type: "p",
            text: "This Privacy Policy explains how PATCH handles your information when you create an account and use the website.",
          },
          { type: "h2", id: "data-we-collect", text: "Information we collect" },
          {
            type: "list",
            items: [
              {
                title: "Account details",
                text: "Your email address, display name, optional username, and onboarding preference.",
              },
              {
                title: "Sign-in providers",
                text: "Basic linked provider identifiers when you choose Google or GitHub sign-in.",
              },
              {
                title: "Workspace metadata",
                text: "Project name, source type, branch name, and when you last opened a project.",
              },
            ],
          },
          { type: "h2", id: "how-we-use-data", text: "How we use your data" },
          {
            type: "p",
            text: "We use your information only to authenticate you, personalize your workspace, and send verification emails. We do not sell your personal information or use your private code for advertising.",
          },
          { type: "h2", id: "verification-codes", text: "Verification codes & cookies" },
          {
            type: "p",
            text: "One-time verification codes are hashed before storage and expire after 5 minutes. Session cookies are used solely to keep you securely signed in.",
          },
          { type: "h2", id: "your-rights", text: "Managing your data" },
          {
            type: "p",
            text: "You can remove projects from your Workspace, revoke GitHub permissions anytime, or request account deletion through the Contact page.",
          },
        ],
      },
      {
        slug: "terms-of-service",
        folderId: "security-legal",
        title: "Terms of Service",
        shortTitle: "Terms of Service",
        summary:
          "Clear, plain-language guidelines for using PATCH responsibly.",
        readTime: "3 min read",
        updated: "Dec 2026",
        blocks: [
          {
            type: "p",
            text: "By using PATCH, you agree to these Terms of Service. If you do not agree, please discontinue use of the service.",
          },
          { type: "h2", id: "responsible-use", text: "Responsible use" },
          {
            type: "list",
            items: [
              { title: "Your own code", text: "Only connect repositories or folders that you own or have permission to access." },
              { title: "Account safety", text: "Keep your login credentials and email inbox secure." },
              { title: "Respectful usage", text: "Do not attempt to disrupt the service or access other users' workspaces." },
            ],
          },
          { type: "h2", id: "ownership", text: "Your code stays yours" },
          {
            type: "p",
            text: "You retain full ownership of all repositories, files, and changes you work on inside PATCH.",
          },
          { type: "h2", id: "updates", text: "Updates to these terms" },
          {
            type: "p",
            text: "As PATCH grows, we may update these terms. Continued use after an update means you accept the revised version.",
          },
        ],
      },
      {
        slug: "data-retention",
        folderId: "security-legal",
        title: "Data Retention",
        shortTitle: "Data Retention",
        summary:
          "How long PATCH keeps verification codes, sessions, and workspace records.",
        readTime: "2 min read",
        updated: "Dec 2026",
        blocks: [
          {
            type: "table",
            headers: ["Data type", "Retention window", "Details"],
            rows: [
              ["Verification codes", "5 minutes", "Stored hashed and expire automatically."],
              ["Sign-in sessions", "Until sign-out", "Revoked immediately when you log out."],
              ["Projects", "Until deleted", "Removed whenever you delete a project."],
            ],
          },
        ],
      },
    ],
  },
  {
    id: "support-help",
    title: "Support & Help",
    description: "Contact, FAQs, and updates",
    icon: "message",
    pages: [
      {
        slug: "contact",
        folderId: "support-help",
        title: "Contact & Support",
        shortTitle: "Contact",
        summary:
          "Need help with PATCH or have a question, bug report, or feedback? Reach out directly below.",
        readTime: "1 min read",
        updated: "Dec 2026",
        blocks: [
          {
            type: "p",
            text: "For any queries, technical problems, privacy requests, or product feedback, feel free to get in touch using the email below.",
          },
          {
            type: "contact",
            channels: [
              {
                label: "Direct Contact",
                value: "neelabhshukla744@gmail.com",
                description:
                  "For any queries, issues, privacy requests, or feedback regarding PATCH.",
                copyable: true,
                href: "mailto:neelabhshukla744@gmail.com",
              },
            ],
          },
          { type: "h2", id: "helpful-details", text: "Helpful details to include" },
          {
            type: "list",
            items: [
              { title: "Page or feature", text: "Let us know which part of PATCH you were using." },
              { title: "What happened", text: "A short description (or screenshot) of the issue or question." },
            ],
          },
        ],
      },
      {
        slug: "faq",
        folderId: "support-help",
        title: "Frequently Asked Questions",
        shortTitle: "FAQ",
        summary:
          "Comprehensive answers covering getting started, accounts, workspaces, GitHub integration, privacy, safety, and support.",
        readTime: "6 min read",
        updated: "Dec 2026",
        blocks: [
          { type: "h2", id: "general", text: "General & Getting Started" },
          { type: "h3", id: "what-is-patch", text: "What is PATCH?" },
          {
            type: "p",
            text: "PATCH is a calm, focused coding workspace designed to help you connect repositories, explore code cleanly, and review structured diffs before shipping changes.",
          },
          { type: "h3", id: "need-api-keys", text: "Do I need any API keys to use PATCH?" },
          {
            type: "p",
            text: "No. Just sign up with your email or Google/GitHub account on the website and you can start using your workspace immediately.",
          },
          { type: "h3", id: "need-to-install", text: "Do I need to install desktop software?" },
          {
            type: "p",
            text: "No installation is required. PATCH works directly in your modern web browser on desktop and mobile devices.",
          },
          { type: "h3", id: "who-is-it-for", text: "Who is PATCH built for?" },
          {
            type: "p",
            text: "PATCH is built for solo builders, students, product engineers, and teams who want a cleaner way to inspect codebases and review focused edits without visual clutter.",
          },
          { type: "h3", id: "current-version", text: "Which version of PATCH is currently live?" },
          {
            type: "p",
            text: "You are viewing documentation for PATCH V.1.0. New updates and improvements are recorded on the Changelog page.",
          },

          { type: "h2", id: "accounts", text: "Account & Sign-In" },
          { type: "h3", id: "how-to-sign-up", text: "How do I create an account?" },
          {
            type: "p",
            text: "Click Sign Up / Start Free from the homepage or Docs header. You can register using your email address (verified via a one-time code) or through Google or GitHub sign-in.",
          },
          { type: "h3", id: "expired-code", text: "My verification code expired — what should I do?" },
          {
            type: "p",
            text: "For security, one-time email verification codes expire automatically after 5 minutes. Simply request a new code on the Verify Email screen and enter the latest one.",
          },
          { type: "h3", id: "no-email", text: "I did not receive the verification email." },
          {
            type: "p",
            text: "Check your spam or promotions folder first and make sure your email address was spelled correctly. Wait a minute before requesting a new code. If the problem continues, contact us via the Contact page.",
          },
          { type: "h3", id: "onboarding-step", text: "Why does PATCH ask for my name and use case after sign-up?" },
          {
            type: "p",
            text: "Onboarding personalizes your Workspace dashboard with your display name, optional username, and workflow preferences. It takes less than a minute to complete.",
          },
          { type: "h3", id: "sign-out", text: "How do I sign out or switch accounts?" },
          {
            type: "p",
            text: "Open your profile menu in the top-right corner of the Workspace header and select Sign Out. Your session ends immediately so you can sign in with another account.",
          },

          { type: "h2", id: "workspaces", text: "Workspace & Projects" },
          { type: "h3", id: "add-project", text: "How do I open my first project?" },
          {
            type: "p",
            text: "After signing in, visit your Workspace dashboard and choose to import a GitHub repository, open a local folder from your computer, or start with a built-in starter template.",
          },
          { type: "h3", id: "multiple-projects", text: "Can I keep multiple projects in one account?" },
          {
            type: "p",
            text: "Yes. Every project stays neatly organized in your Workspace dashboard, and your most recently opened projects appear right at the top.",
          },
          { type: "h3", id: "github-vs-local", text: "GitHub import vs. local folder — which should I choose?" },
          {
            type: "p",
            text: "Choose GitHub when you want branch-based access across devices. Choose a local folder when inspecting code stored directly on your machine.",
          },
          { type: "h3", id: "skipped-folders", text: "Why are folders like node_modules or .next hidden?" },
          {
            type: "p",
            text: "PATCH automatically skips dependency caches, build outputs, and internal metadata (`node_modules`, `.next`, `dist`, `build`, `coverage`, and `.git`) so your file tree stays fast and focused on real source code.",
          },
          { type: "h3", id: "starter-templates", text: "Can I try PATCH without connecting my own repository?" },
          {
            type: "p",
            text: "Yes. Select a starter template inside the Workspace dashboard to explore PATCH's interface and file browsing right away.",
          },
          { type: "h3", id: "delete-project", text: "How do I remove a project from my Workspace?" },
          {
            type: "p",
            text: "Deleting a project inside PATCH removes its Workspace record only. It never deletes your original GitHub repository or files stored on your computer.",
          },

          { type: "h2", id: "github", text: "GitHub Integration" },
          { type: "h3", id: "github-access", text: "Does PATCH require access to all of my GitHub repositories?" },
          {
            type: "p",
            text: "No. When installing the GitHub App, you can grant access either to all repositories or only to the specific repositories you choose.",
          },
          { type: "h3", id: "choose-branch", text: "Can I choose a specific branch when importing a repository?" },
          {
            type: "p",
            text: "Yes. After selecting a repository, you can pick the exact branch you want to open inside your Workspace.",
          },
          { type: "h3", id: "revoke-github", text: "How do I disconnect or revoke GitHub access?" },
          {
            type: "p",
            text: "You can update repository permissions or uninstall the GitHub App anytime from your GitHub account settings.",
          },

          { type: "h2", id: "diffs", text: "Diff Review & Safety" },
          { type: "h3", id: "edit-without-asking", text: "Does PATCH change my files without asking?" },
          {
            type: "p",
            text: "No. PATCH is built around transparent, calm review so you always see what changes and stay in full control of your code.",
          },
          { type: "h3", id: "how-diffs-work", text: "How do I read added and removed lines in a diff?" },
          {
            type: "p",
            text: "Added and removed lines are highlighted distinctly with aligned line numbers in monospace font so you can quickly verify exact edits before approving.",
          },

          { type: "h2", id: "privacy-security", text: "Privacy, Security & Legal" },
          { type: "h3", id: "who-owns-code", text: "Who owns the code and projects I open in PATCH?" },
          {
            type: "p",
            text: "You do. You retain full ownership and rights over all of your repositories, files, and edits.",
          },
          { type: "h3", id: "private-projects", text: "Can other users see my projects?" },
          {
            type: "p",
            text: "No. Every project and workspace record is strictly scoped to your authenticated account.",
          },
          { type: "h3", id: "sell-data", text: "Does PATCH sell my personal data or use private code for ads?" },
          {
            type: "p",
            text: "No. Your account details are used strictly to sign you in, personalize your Workspace, and send verification emails.",
          },
          { type: "h3", id: "delete-account", text: "How can I request account or data deletion?" },
          {
            type: "p",
            text: "Reach out through the Contact page using the email linked to your account and we will handle your request.",
          },

          { type: "h2", id: "docs-support", text: "Documentation & Support" },
          { type: "h3", id: "search-docs", text: "How can I search these docs quickly?" },
          {
            type: "p",
            text: "Press `/` anywhere on a docs page to jump straight into the Filter docs box on the left sidebar and filter folders and pages instantly.",
          },
          { type: "h3", id: "report-bug", text: "Where should I report a bug or share feedback?" },
          {
            type: "p",
            text: "Visit the Contact & Support page in the sidebar to copy our contact email or send a message directly. Including the page name and a short description helps us resolve issues faster.",
          },
        ],
      },
      {
        slug: "changelog",
        folderId: "support-help",
        title: "Changelog",
        shortTitle: "Changelog",
        summary:
          "Recent improvements and release highlights for PATCH.",
        readTime: "2 min read",
        updated: "Dec 2026",
        status: {
          label: "V.1.0",
          detail: "Current documentation & workspace release",
          tone: "lime",
        },
        blocks: [
          { type: "h2", id: "v1-0", text: "V.1.0 — December 2026" },
          {
            type: "list",
            items: [
              { title: "Documentation Hub", text: "Launched the structured multi-page user guide with live filtering, right-side outline, and animated reading thread." },
              { title: "Workspace & Projects", text: "Streamlined project dashboard with GitHub repository import, local folder browsing, and starter templates." },
              { title: "Sign-In & Onboarding", text: "Added email one-time code verification, OAuth sign-in, and guided profile setup." },
            ],
          },
        ],
      },
    ],
  },
];

export const ALL_DOC_PAGES: DocPage[] = DOC_FOLDERS.flatMap((folder) => folder.pages);

export const DEFAULT_DOC_SLUG = "overview";

export function getDocPageBySlug(slug: string): {
  page: DocPage;
  folder: DocFolder;
  prev: DocPage | null;
  next: DocPage | null;
} | null {
  const index = ALL_DOC_PAGES.findIndex((p) => p.slug === slug);
  if (index === -1) return null;

  const page = ALL_DOC_PAGES[index];
  const folder = DOC_FOLDERS.find((f) => f.id === page.folderId)!;

  return {
    page,
    folder,
    prev: index > 0 ? ALL_DOC_PAGES[index - 1] : null,
    next: index < ALL_DOC_PAGES.length - 1 ? ALL_DOC_PAGES[index + 1] : null,
  };
}

export function getDocToc(page: DocPage): Array<{ id: string; text: string; level: 2 | 3 }> {
  const headings: Array<{ id: string; text: string; level: 2 | 3 }> = [];
  for (const block of page.blocks) {
    if (block.type === "h2") {
      headings.push({ id: block.id, text: block.text, level: 2 });
    } else if (block.type === "h3") {
      headings.push({ id: block.id, text: block.text, level: 3 });
    }
  }
  return headings;
}
