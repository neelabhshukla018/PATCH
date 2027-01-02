# PATCH

**Understand repositories, write focused changes, and verify every diff in one workspace.**

PATCH is an AI-assisted software engineering workspace built with Next.js, TypeScript, Prisma, and PostgreSQL. It connects repository scanning, codebase intelligence, structured task planning, approval-gated change sets, diff review, command execution, verification, recovery, and preview servers into a single auditable workflow.

![PATCH landing page](docs/assets/landing-hero.jpg)

---

## What PATCH Is

Ordinary AI chat interfaces return unverified code snippets detached from repository structure, change history, and execution feedback. PATCH is designed as a structured engineering workspace where changes follow an explicit lifecycle:

1. **Connect or create a project** — start from a starter template, open a local folder in your browser, or connect a GitHub repository.
2. **Scan and understand** — inspect file structure, frameworks, dependencies, imports, symbols, entry points, and impact relationships.
3. **Plan before editing** — generate structured task plans with dependencies, file references, acceptance criteria, and risk levels before modifying code.
4. **Review structured change sets and diffs** — group edits into versioned change sets with conflict checks, review comments, approvals, and line-level diffs.
5. **Execute, verify, and recover** — run allowlisted commands in isolated temporary workspaces (for PATCH-created projects), record real stdout/stderr/exit codes, run verification checks, and use rollback or recovery flows when operations fail.

### Who It Is For

- Developers exploring, auditing, or refactoring an unfamiliar codebase.
- Solo builders and small teams who want explicit approval gates, diff reviews, and execution history around AI-assisted changes.
- Engineers prototyping or testing starter projects in Next.js, React + Vite, Node.js, or Python.

---

## Screenshots

| Landing Page | Workspace Dashboard |
| --- | --- |
| ![PATCH landing page](docs/assets/landing-hero.jpg) | ![PATCH workspace dashboard](docs/assets/workspace-dashboard.jpg) |

| Documentation Portal | Project Workspace |
| --- | --- |
| ![PATCH documentation portal](docs/assets/docs-portal.jpg) | ![PATCH project workspace](docs/assets/project-workspace.jpg) |

---

## Features

PATCH distinguishes clearly between fully implemented capabilities and areas that are restricted by adapter or environment boundaries.

### Implemented

- **Authentication & onboarding** — Better Auth with 6-digit hashed email OTP verification (via Resend), optional Google and GitHub OAuth sign-in (`disableImplicitSignUp: true`), same-email account linking, database-backed rate limits, and hard 24-hour session expiration.
- **Project workspace & templates** — Create projects from 5 starter templates (`empty`, `nextjs`, `react-vite`, `nodejs`, `python`), open local folders via the browser File System Access API, or import GitHub repositories via a read-only GitHub App.
- **Codebase scanning & intelligence** — File inventory, language/framework/dependency/import/symbol/entry-point analysis, architecture summaries, relationship graphs, impact analysis, and persisted `ProjectScan` records.
- **Agent conversations & AI provider layer** — Persistent conversations, context budgeting, code search retrieval, intent classification, and server-side Gemini integration via `AgentProviderRegistry`.
- **Task & engineering planning** — Structured `AgentTaskPlan` and `AgentTask` decomposition, dependency validation, prioritization, revision history, approval/rejection/cancellation, and duplicate/revise workflows.
- **Multi-file change sets & diff review** — Versioned `ChangeSet` lifecycle (draft, validate, submit, approve/reject, apply, cancel, rollback), conflict detection, inline diff review decisions, comments, and risk indicators.
- **File operations & history** — Security-checked create, edit, delete, and rename operations with relative-path validation, sensitive-file blocking, operation history (`FileOperationRecord`), and rollback support for database-backed projects.
- **Execution engine & event streaming** — Task scheduling, tool orchestration, approval gates (`AgentExecutionApproval`), decision persistence (`AgentDecision`), idempotency keys, pause/resume/cancel/retry/skip controls, and event history.
- **Command execution (Created projects)** — Shell-free execution of allowlisted executables (`node`, `npm`, `pnpm`, `yarn`, `bun`, `npx`, `git`, `python`, `python3`, `pytest`, `tsc`, `eslint`) in ephemeral temporary workspaces with approval required for mutating commands and dependency installs.
- **Verification & safe recovery** — Structured verification runs (`VerificationRun`, `VerificationCheckResult`), failure analysis, recovery planning/approval/execution/reconciliation (`RecoveryRun`, `RecoveryItem`), and exportable engineering reports (`EngineeringReport`).
- **Preview server lifecycle (Created projects)** — Framework detection, local port allocation, bounded log buffering, readiness checks, start/stop/restart controls, and kill-switch support (`PATCH_DISABLE_PREVIEW_SERVERS`).
- **Health & readiness probes** — `GET /api/health?probe=live` (process liveness) and `GET /api/health` (database readiness).

### Limited or Not Yet Implemented

- **Local project command execution** — Not supported on the server; reports `requiresBridge: true` because no local companion execution bridge is configured.
- **GitHub write operations & remote execution** — GitHub App access is strictly read-only (`Contents: Read-only`, `Metadata: Read-only`). No commits, pushes, branch creation, or remote snapshot runners are configured.
- **Additional AI providers** — Only `gemini` is registered in `AgentProviderRegistry`. `openai-compatible` and `anthropic` return `PROVIDER_NOT_IMPLEMENTED`.
- **Container / VM sandboxing** — Command execution for Created projects uses process-level temporary directories (`os.tmpdir()`), not containers or virtual machines.

---

## Architecture

```mermaid
flowchart TB
  User["Browser UI (Next.js App Router)"]
  API["Next.js Route Handlers (src/app/api)"]
  Auth["Better Auth + DB Rate Limits"]
  Agent["Agent, Planning & Orchestration Engine"]
  AI["AI Provider Registry (Gemini)"]
  Adapters["Project Adapters"]
  Created["Created Adapter (DB Virtual FS)"]
  Local["Local Adapter (Browser Handle Only)"]
  GitHub["GitHub Adapter (Read-Only App API)"]
  Files["File Operations, Diffs & Change Sets"]
  Exec["Execution & Preview Engine (Temp Workspace)"]
  Verify["Verification, Recovery & Reports"]
  DB[("PostgreSQL / Neon (Prisma 7)")]

  User --> API
  User <--> Local
  API --> Auth
  Auth --> DB
  API --> Agent
  Agent --> AI
  Agent --> Adapters
  Adapters --> Created
  Adapters --> Local
  Adapters --> GitHub
  Agent --> Files
  Agent --> Exec
  Agent --> Verify
  Created --> DB
  Files --> DB
  Exec --> DB
  Verify --> DB
```

### Project Adapters & Real Capabilities

| Adapter | Storage Backend | Read / Scan | File Edits & Diffs | Command Execution & Preview | Key Limitation |
| --- | --- | --- | --- | --- | --- |
| **Created** (`CREATED`) | Neon PostgreSQL (`ProjectFile`) | Yes | Yes, with recoverable DB backups (non-sensitive, size-limited) | Yes, in ephemeral `os.tmpdir()` workspace | Virtual storage only — no local directory is created automatically on disk; process-level temp isolation is **not** a container or VM |
| **Local** (`LOCAL`) | Browser File System Access API | Browser-side only | Browser-side only (server stores metadata) | **No** (no local bridge configured) | Browser handles are ephemeral per session (`needs_reconnect`); server never reads or uploads local file contents permanently |
| **GitHub** (`GITHUB`) | GitHub App REST API | Read-only | Read-only preview | **No** (no snapshot runner configured) | Strictly read-only (`Contents: Read-only`, `Metadata: Read-only`); no commits, pushes, or branch creation |

### Execution Isolation Boundary

For **Created** projects, commands run through `CreatedIsolatedExecutionProvider`:

- Materializes only non-sensitive, validated `ProjectFile` entries into a fresh `os.tmpdir()/patch-exec-<uuid>` directory.
- Spawns executables shell-free against an explicit allowlist and rejects shell metacharacters, parent traversal, OS paths, and sensitive argument patterns.
- Scrubs environment variables and caps stdout/stderr at 128 KB per stream.
- Enforces timeouts (30s default, 2m max for standard commands; longer configurable limits for approved dependency installs).
- Links cached dependencies by manifest hash outside PostgreSQL (approved bare `npm install` / `npm ci` runs with `--ignore-scripts`).
- Cleans up the temporary workspace after execution.

> **Important:** Process-level temporary directory isolation is **not** equivalent to a container or virtual machine sandbox. Do not use it for untrusted multi-tenant code execution without adding a container or VM isolation layer.

---

## Technology Stack

| Layer | Technology | Role |
| --- | --- | --- |
| Framework | Next.js `16.5.3` (App Router, Turbopack) | Full-stack web UI and API route handlers |
| UI | React `19.3.1`, Tailwind CSS `4.3.3`, `lucide-react`, `framer-motion`, `gsap` | Workspace interface, icons, and motion |
| Language & Validation | TypeScript `^5` (`strict: true`), `zod` `^4.6.7` | End-to-end static typing and schema validation |
| Database & ORM | PostgreSQL (Neon), Prisma `^7.10.1`, `@prisma/adapter-pg`, `pg` | Persistence, migrations, and typed data access |
| Authentication | Better Auth `^1.7.32` | Email OTP, OAuth, sessions, and DB rate limiting |
| Email | Resend `^6.51.2` | Transactional OTP email delivery |
| AI Provider | Google Gemini (`gemini-3.5-flash-lite` default) | Server-side agent reasoning and planning |
| Testing | Node.js Test Runner (`node --test`), Playwright `^1.66.1` | Unit/integration, contract, and browser E2E tests |

---

## Getting Started

### Prerequisites

- **Node.js 24** (matches `.github/workflows/ci.yml`; `npm` is bundled with Node.js)
- **PostgreSQL database** (e.g., [Neon](https://neon.tech) with both pooled and direct connection strings)
- **Git**
- Optional depending on which features you use:
  - **Gemini API key** for the AI agent
  - **Resend API key** for email OTP sign-in
  - **Google / GitHub OAuth credentials** for social sign-in
  - **GitHub App credentials** for read-only repository import
  - **Python 3** (optional) if running Python templates in Created projects

### 1. Clone the repository

```bash
git clone https://github.com/neelabhshukla018/PATCH.git
cd PATCH
```

### 2. Install dependencies

CI installs with `--legacy-peer-deps`:

```bash
npm ci --legacy-peer-deps
```

### 3. Configure environment variables

Copy the example file and fill in your local values (never commit `.env`):

**macOS / Linux:**

```bash
cp .env.example .env
```

**Windows (PowerShell):**

```powershell
Copy-Item .env.example .env
```

Generate a strong `BETTER_AUTH_SECRET`:

**macOS / Linux:**

```bash
openssl rand -base64 32
```

**Windows (PowerShell):**

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

### 4. Set up the database and Prisma

`prisma.config.ts` uses `DIRECT_URL` (unpooled) for migrations and introspection, while the runtime Prisma client uses `DATABASE_URL` (pooled).

```bash
npx prisma validate
npx prisma generate
npx prisma migrate dev
```

For production/CI environments where migrations are already committed:

```bash
npx prisma migrate deploy
```

### 5. Start the development server

```bash
npm run dev
```

Open `http://localhost:3000`. Verify readiness at `http://localhost:3000/api/health`.

---

## Environment Variables

All variables below are verified against `.env.example` and source code usage. Never commit real credentials or reuse `GOOGLE_CLIENT_SECRET` as `GEMINI_API_KEY`.

| Variable | Purpose | Required | Example Placeholder |
| --- | --- | --- | --- |
| `DATABASE_URL` | Pooled PostgreSQL connection string used by Prisma Client at runtime | **Yes** | `postgresql://USER:PASSWORD@HOST-pooler.REGION.aws.neon.tech/DATABASE?sslmode=require&channel_binding=require` |
| `DIRECT_URL` | Direct (unpooled) PostgreSQL connection string used by Prisma CLI (`prisma.config.ts`) | **Yes** | `postgresql://USER:PASSWORD@HOST.REGION.aws.neon.tech/DATABASE?sslmode=require&channel_binding=require` |
| `BETTER_AUTH_SECRET` | Secret used by Better Auth for signing sessions, cookies, and auth intent | **Yes** | `REPLACE_WITH_32_BYTE_BASE64_SECRET` |
| `BETTER_AUTH_URL` | Canonical application base URL (defaults to `http://localhost:3000` only in non-production) | Production | `http://localhost:3000` |
| `GOOGLE_CLIENT_ID` | Google OAuth client ID (callback: `/api/auth/callback/google`) | Optional | `""` |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret | Optional | `""` |
| `GITHUB_CLIENT_ID` | GitHub OAuth client ID for sign-in (`read:user`, `user:email`) | Optional | `""` |
| `GITHUB_CLIENT_SECRET` | GitHub OAuth client secret | Optional | `""` |
| `GITHUB_APP_ID` | GitHub App ID for least-privilege read-only repo access | Optional | `""` |
| `GITHUB_APP_SLUG` | GitHub App slug used for installation redirects | Optional | `""` |
| `GITHUB_APP_PRIVATE_KEY` | GitHub App PEM private key (literal `\n` or multiline) | Optional | `""` |
| `RESEND_API_KEY` | Resend API key for sending 6-digit email OTP verification codes | Optional (for OTP) | `""` |
| `EMAIL_FROM` | Sender identity for OTP emails (defaults to `PATCH <onboarding@resend.dev>`) | Optional | `PATCH <onboarding@resend.dev>` |
| `PATCH_AI_PROVIDER` | Active AI provider ID (currently only `gemini` is registered) | Optional (default: `gemini`) | `gemini` |
| `GEMINI_API_KEY` | Server-side Google Gemini API key for the agent | Optional (for AI) | `""` |
| `GEMINI_MODEL` | Gemini model identifier | Optional | `gemini-3.5-flash-lite` |
| `PATCH_DISABLE_COMMAND_EXECUTION` | Kill-switch (`true`, `1`, or `yes`) to disable command execution for Created projects | Optional | `false` |
| `PATCH_DISABLE_PREVIEW_SERVERS` | Kill-switch to disable preview server startup | Optional | `false` |
| `PORT` | HTTP port override (used by Playwright/server startup) | Optional | `3000` |
| `PLAYWRIGHT_BASE_URL` | Base URL targeted by Playwright browser tests (default `http://127.0.0.1:3199`) | Optional (E2E) | `http://127.0.0.1:3199` |

---

## Development Workflow

All scripts below match `package.json` and `.github/workflows/ci.yml`:

| Task | Command |
| --- | --- |
| Development server | `npm run dev` |
| ESLint | `npm run lint` |
| TypeScript check | `npx tsc --noEmit` |
| Unit & integration tests | `npm test` |
| E2E contract & rate-limit tests | `npm run test:e2e` |
| Playwright browser tests | `npm run test:e2e:browser` |
| Production build | `npm run build` |
| Start production server | `npm run start` |

> **Note:** Running `npx playwright test` (`npm run test:e2e:browser`) expects a running server at `PLAYWRIGHT_BASE_URL` (default `http://127.0.0.1:3199`). Authenticated browser tests run only when `playwright/.auth/staging.json` is present.

---

## Security & Permissions

- **Authentication** — Better Auth handles email OTP (hashed storage, 5-minute TTL, max 5 attempts, 3 sends/minute) and OAuth sign-in with `disableImplicitSignUp: true`. Sessions expire after 24 hours without sliding refresh, use `HttpOnly` + `SameSite=Lax` cookies (`Secure` in production), and enforce database-backed rate limits.
- **Permission approvals** — Plans, file mutations, destructive actions, terminal commands, dependency installs, and recovery retries are modeled through explicit approval states (`AgentApprovalKind`, `AgentApprovalDecision`).
- **Destructive action & path safeguards** — Relative-path validation blocks path traversal, absolute OS paths, and sensitive files/directories (`.env`, `.ssh`, `.aws`, `.gnupg`, private keys, certificates). Safe templates like `.env.example` remain allowed outside sensitive directories.
- **Secret handling** — API keys and tokens are server-only (`import "server-only"`). Output scrubbing filters secret-like values from command and preview logs, and GitHub App installation tokens are generated short-lived on the server without plaintext storage.
- **GitHub access limitations** — Repository integration requests only `Contents: Read-only` and `Metadata: Read-only`. No remote writes are performed.
- **Execution boundaries** — Command execution is allowlist-only, shell-free, scrubbed, capped in output size and runtime, and isolated to ephemeral temp directories. It is **not** a container or VM sandbox.

---

## Project Structure

```text
PATCH/
├── .github/workflows/ci.yml   # GitHub Actions CI pipeline
├── docs/
│   └── assets/                # Screenshots referenced by README
├── prisma/
│   ├── schema.prisma          # PostgreSQL schema (Prisma 7)
│   └── migrations/            # Committed database migrations
├── public/                    # Static assets
├── src/
│   ├── app/                   # Next.js App Router pages and API routes
│   │   ├── api/               # Auth, GitHub, health, onboarding, and project APIs
│   │   ├── docs/              # Public documentation pages
│   │   └── workspace/         # Dashboard and project workspace routes
│   ├── components/            # UI, auth, docs, layout, and workspace components
│   ├── generated/prisma/      # Generated Prisma Client output
│   └── lib/
│       ├── agent/             # Agent engine, changes, execution, planning, preview,
│       │                      # providers, recovery, review, tools, verification
│       ├── codebase/          # Scanners, analyzers, relationship graph, security
│       └── projects/          # Project service, detection, and source adapters
├── tests/                     # Node unit/integration tests and E2E suites
│   └── e2e/browser/           # Playwright Chromium acceptance specs
├── .env.example               # Environment variable template
├── next.config.ts             # Next.js configuration
├── playwright.config.ts       # Playwright configuration
├── prisma.config.ts           # Prisma CLI configuration
└── tsconfig.json              # TypeScript configuration (strict)
```

---

## Roadmap & Known Limitations

### Available Today

- Multi-source workspace supporting Created, Local, and GitHub (read-only) projects.
- Repository scanning, codebase intelligence, and impact analysis.
- Gemini-powered agent conversations, structured task/engineering planning, versioned change sets, diff review, approval workflows, execution history, verification runs, recovery runs, and preview servers (Created projects).
- Automated CI validation (`prisma validate`, `prisma generate`, `tsc --noEmit`, `eslint`, unit/contract tests, and `next build`).

### Known Limitations

- Local projects have no local companion runtime for command execution or server-side file access.
- GitHub projects are read-only and do not support remote execution, commits, or pushes.
- Only Google Gemini is currently implemented in `AgentProviderRegistry`.
- Created-project execution uses process-level temporary directories, not containers or VMs.
- `node_modules`, Python virtual environments, and build outputs are cached locally per manifest hash outside PostgreSQL and are not persisted back to `ProjectFile`.

### Potential Future Work

- Authenticated local execution bridge for Local projects.
- Ephemeral container/VM sandbox runners for Created and GitHub snapshot execution.
- Additional AI provider implementations behind `AgentProviderRegistry`.
- Formal open-source `LICENSE`, `CODE_OF_CONDUCT.md`, and `SECURITY.md` files.

---

## Contributing, License & Support

- **Contributing** — Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.
- **License** — No `LICENSE` file is currently present in this repository. All rights remain reserved by the repository owner until an explicit open-source license is added.
- **Issues & Support** — Report bugs or propose features through the [GitHub Issues](https://github.com/neelabhshukla018/PATCH/issues) page for `neelabhshukla018/PATCH`.
