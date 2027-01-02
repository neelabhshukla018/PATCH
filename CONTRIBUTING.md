# Contributing to PATCH

Thank you for your interest in contributing to PATCH. This guide covers local setup, repository conventions, security rules, testing expectations, and the pull request workflow.

Contributions should prioritize **correctness, honesty, and security** over surface polish. Every execution event, capability flag, and verification result in PATCH must reflect what actually happened.

---

## Table of Contents

- [Code of Conduct](#code-of-conduct)
- [Prerequisites](#prerequisites)
- [Getting Started](#getting-started)
- [Repository Architecture Overview](#repository-architecture-overview)
- [Branch Naming Conventions](#branch-naming-conventions)
- [Coding Standards](#coding-standards)
- [PATCH-Specific Rules](#patch-specific-rules)
- [Testing Expectations](#testing-expectations)
- [Commit Message Conventions](#commit-message-conventions)
- [Pull Request Workflow & Checklist](#pull-request-workflow--checklist)
- [Reporting Bugs](#reporting-bugs)
- [Requesting Features](#requesting-features)
- [Reporting Security Vulnerabilities](#reporting-security-vulnerabilities)
- [Documentation Contributions](#documentation-contributions)

---

## Code of Conduct

A formal `CODE_OF_CONDUCT.md` file has not been added to this repository yet. Until one is published, please keep all discussions respectful, constructive, and focused on engineering quality.

---

## Prerequisites

- **Node.js 24** (matches `.github/workflows/ci.yml`)
- **Git**
- **PostgreSQL** database (such as Neon) with both pooled (`DATABASE_URL`) and direct (`DIRECT_URL`) connection strings
- Optional keys in `.env` depending on the area you work on: `GEMINI_API_KEY`, `RESEND_API_KEY`, Google/GitHub OAuth credentials, and GitHub App credentials (see [README.md](README.md#environment-variables))

---

## Getting Started

### 1. Fork and clone

1. Fork `https://github.com/neelabhshukla018/PATCH` on GitHub.
2. Clone your fork locally:

```bash
git clone https://github.com/<your-username>/PATCH.git
cd PATCH
git remote add upstream https://github.com/neelabhshukla018/PATCH.git
```

### 2. Install dependencies

Use the same command CI runs:

```bash
npm ci --legacy-peer-deps
```

### 3. Configure environment variables

Copy `.env.example` to `.env` and fill in your local values. Never commit `.env` or paste real credentials into issues, PRs, or docs.

**macOS / Linux:**

```bash
cp .env.example .env
openssl rand -base64 32
```

**Windows (PowerShell):**

```powershell
Copy-Item .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

### 4. Configure the database

```bash
npx prisma validate
npx prisma generate
npx prisma migrate dev
```

### 5. Run PATCH locally

```bash
npm run dev
```

Visit `http://localhost:3000`. You can check process liveness at `/api/health?probe=live` and database readiness at `/api/health`.

---

## Repository Architecture Overview

| Directory | Responsibility |
| --- | --- |
| `src/app/` | Next.js App Router pages and API route handlers (`src/app/api/`) |
| `src/components/` | React UI components (`auth/`, `docs/`, `layout/`, `workspace/`, etc.) |
| `src/lib/projects/` | Project metadata, detection, explorer sync, and source adapters (`created`, `local`, `github`) |
| `src/lib/codebase/` | Repository scanning, language/framework/symbol/import analysis, relationship graphs, scanner security |
| `src/lib/agent/` | Conversations, context budgeting, AI provider registry (`providers/`), planning (`planning/`), change sets (`changes/`), execution engine (`engine/`), command execution (`execution/`), preview servers (`preview/`), verification (`verification/`), recovery (`recovery/`), file tools (`tools/`), and engineering reports (`review/`) |
| `prisma/` | Prisma 7 schema (`schema.prisma`) and SQL migrations (`migrations/`) |
| `tests/` | Node.js test suite (`*.test.mjs`) and E2E/Playwright specs (`tests/e2e/`) |

---

## Branch Naming Conventions

Create a branch from an up-to-date `main` branch using one of these prefixes:

- `feat/<short-description>` — new features or capabilities
- `fix/<short-description>` — bug fixes
- `docs/<short-description>` — documentation updates
- `test/<short-description>` — test additions or test improvements
- `refactor/<short-description>` — code restructuring without behavior changes

Examples:

- `feat/local-bridge-capability-flag`
- `fix/changeset-conflict-detection`
- `docs/update-env-table`
- `test/recovery-planner-edge-cases`
- `refactor/extract-route-validator`

---

## Coding Standards

- **TypeScript strictness** — `tsconfig.json` enables `"strict": true`. Avoid `any`, unsafe type assertions, and unvalidated external input. Use `zod` for request/response schema validation where appropriate.
- **Follow existing conventions** — Keep server-only modules marked with `import "server-only"`. Follow existing folder boundaries under `src/lib/agent/` and `src/lib/projects/`.
- **Error handling** — Use domain error classes (such as `AgentError`, `ExecutionError`, `FileOperationError`, `PreviewError`, and `ProjectSessionError`) with explicit status codes and machine-readable error codes rather than swallowing errors or returning generic success payloads.
- **Security-first development** — Validate relative paths with `validateRelativeProjectPath`, guard sensitive files with `isBlockedSensitivePath`, sanitize spawned environments, and never construct shell strings for command execution.
- **No hardcoded secrets** — Never commit API keys, tokens, OAuth secrets, database URLs, or private keys. Never fall back from `GEMINI_API_KEY` to `GOOGLE_CLIENT_SECRET`.
- **No fabricated execution or progress** — Never emit fake command output, fake verification passes, simulated progress events, or hardcoded capability flags claiming unsupported features work.

---

## PATCH-Specific Rules

Every contributor must follow these rules:

1. **Preserve existing architecture** unless a change is clearly justified and scoped to the task.
2. **Respect adapter-specific capabilities and limitations:**
   - `CREATED` projects use Neon-backed `ProjectFile` records and ephemeral temp-workspace execution.
   - `LOCAL` projects use browser File System Access API handles; never silently upload local files or pretend the server can execute commands locally.
   - `GITHUB` projects are strictly read-only (`Contents: Read-only`, `Metadata: Read-only`); do not add push/commit/write behavior without an explicit approved architectural change.
3. **Never bypass permission checks** or approval gates for plans, file mutations, destructive actions, terminal commands, dependency installs, or recovery retries.
4. **Never expose credentials** in client bundles, logs, diffs, engineering reports, or API responses.
5. **Never weaken authentication or authorization** (ownership checks, `disableImplicitSignUp`, session expiry, cookie attributes, or rate limiting).
6. **Never introduce fake execution or verification results.** If a check or runtime is unavailable, report it honestly as unavailable or blocked.
7. **Include tests for meaningful behavior changes.**
8. **Update documentation** (`README.md`, `CONTRIBUTING.md`, or relevant in-app docs) when setup, environment variables, scripts, or user-visible behavior change.
9. **Avoid unrelated UI redesigns or dependency upgrades** inside focused bug fixes or feature PRs.

---

## Testing Expectations

Run the relevant checks locally before opening a pull request. The CI pipeline runs these exact commands:

```bash
# Schema validation & generated client
npx prisma validate
npx prisma generate

# Static checks
npx tsc --noEmit
npm run lint

# Automated unit & integration tests
npm test

# E2E contract & rate-limit tests
npm run test:e2e

# Production build
npm run build
```

For browser acceptance tests (requires a running server at `PLAYWRIGHT_BASE_URL`, default `http://127.0.0.1:3199`):

```bash
npm run test:e2e:browser
```

When changing security guards, adapters, execution policy, change sets, verification, or recovery logic, add or update targeted regression tests in `tests/`.

---

## Commit Message Conventions

Use [Conventional Commits](https://www.conventionalcommits.org/):

```text
<type>(<optional-scope>): <concise imperative summary>
```

Common types:

- `feat`: new feature or capability
- `fix`: bug fix
- `docs`: documentation-only change
- `test`: adding or updating tests
- `refactor`: behavior-preserving refactor
- `chore`: maintenance, CI, or tooling update

Examples:

- `feat(verification): add timeout guard for check scheduler`
- `fix(github): handle disconnected installation metadata`
- `docs(readme): clarify adapter execution boundaries`
- `test(execution): verify sensitive path blocking`

---

## Pull Request Workflow & Checklist

1. Keep PRs focused on a single concern.
2. Rebase or merge the latest `main` before finalizing.
3. Explain **what changed**, **why it changed**, and **how you verified it** (include exact commands run and results).
4. Note any database migration, environment variable, or adapter-impacting change clearly.

### PR Review Checklist

- [ ] Scope is minimal with no unrelated UI changes or dependency upgrades.
- [ ] `npx tsc --noEmit`, `npm run lint`, and `npm run build` pass.
- [ ] `npm test` and `npm run test:e2e` pass (and new tests cover behavior changes).
- [ ] If `prisma/schema.prisma` changed, `npx prisma validate`, `npx prisma generate`, and migrations are included and verified.
- [ ] Adapter capabilities (`CREATED`, `LOCAL`, `GITHUB`) are accurately respected.
- [ ] Permission checks, approval gates, auth, and ownership validation are preserved.
- [ ] No secrets, `.env` values, or sensitive paths are exposed.
- [ ] No fake execution events, fabricated progress, or mocked verification passes were introduced.
- [ ] Documentation is updated if behavior, scripts, or setup changed.

---

## Reporting Bugs

Open an issue on [GitHub Issues](https://github.com/neelabhshukla018/PATCH/issues) with:

- Clear summary and steps to reproduce.
- Project adapter involved (`CREATED`, `LOCAL`, or `GITHUB`).
- Expected behavior vs. actual behavior.
- Relevant error code, status code, or sanitized logs (strip all secrets, tokens, cookies, and database URLs).
- Environment details (OS, Node.js version, browser if UI-related).

---

## Requesting Features

Open an issue on [GitHub Issues](https://github.com/neelabhshukla018/PATCH/issues) describing:

- The problem or workflow gap you are trying to solve.
- Which project adapter(s) the feature applies to.
- Any security, permission, or isolation considerations.
- Proposed scope and acceptance criteria.

---

## Reporting Security Vulnerabilities

**Do not open a public GitHub issue for security vulnerabilities.**

This repository does not currently have a `SECURITY.md` file or a dedicated security mailing address listed in source. If you discover a vulnerability (such as an auth bypass, ownership leak, command execution escape, or secret exposure), please report it privately through GitHub's **Security Advisories** feature (if enabled on `neelabhshukla018/PATCH`) or contact the repository maintainer privately before public disclosure.

Include a concise description, affected files or routes, reproduction steps, and impact assessment.

---

## Documentation Contributions

- Keep documentation accurate to the current source code — do not document planned features as implemented.
- Verify all commands against `package.json` and `.github/workflows/ci.yml`.
- Verify all environment variable names against `.env.example` and runtime usage.
- Use relative links between repository Markdown files and test that links resolve.
- Never include real credentials, staging tokens, internal-only engineering reports, or private URLs.
