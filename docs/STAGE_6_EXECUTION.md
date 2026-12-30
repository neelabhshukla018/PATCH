# PATCH Stage 6 — Secure Terminal & Command Execution Engine

## Architecture Overview

Stage 6 introduces a dedicated, policy-enforced command execution subsystem under `src/lib/agent/execution/` that integrates with PATCH's existing authentication, project ownership, agent tool registry, and Stage 4 task planner.

### Core Modules
- `execution-types.ts` — Lifecycle statuses, risk levels, capabilities, DTOs, streaming events, limits.
- `command-schemas.ts` — Strict Zod validation schemas for API routes and agent tools.
- `command-policy.ts` — Centralized executable allowlist/blocklist, argument safety checks, working directory validation, environment scrubbing, secret redaction, and safe command tokenizer.
- `workspace-materializer.ts` — Ephemeral temporary workspace creator under `os.tmpdir()` with path traversal guards, sensitive-file exclusion, size/file caps, and guaranteed cleanup.
- `environment-detector.ts` — Host runtime probing (`node`, `npm`, `git`, `python`, `python3`) via shell-free `execFile` and `package.json` script discovery.
- `process-manager.ts` — Shell-free `spawn` lifecycle manager with stdout/stderr byte caps, real-time chunk callbacks, secret scrubbing, timeout enforcement, and process-tree cancellation.
- `provider-registry.ts` — Project-source execution providers (`LocalBridgeExecutionProvider`, `CreatedIsolatedExecutionProvider`, `GitHubReadOnlyExecutionProvider`).
- `execution-history.ts` — Prisma persistence and pagination helpers for `CommandExecution`.
- `execution-service.ts` — Unified orchestrator enforcing ownership, capabilities, policy, server-side approval, streaming, task sync, and concurrency limits.
- `agent-execution-tools.ts` — Typed agent tools registered alongside Stage 5 file tools.

## Provider Capabilities by Project Source

| Project Source | Provider ID | Supported | Isolation | Notes |
| --- | --- | --- | --- | --- |
| **LOCAL** (Browser File System Access API) | `local-bridge` | No (`requiresBridge: true`) | None | Server cannot access browser-held folder handles. Files are never silently uploaded. Reserved for a future authenticated local companion bridge. |
| **CREATED** (Database Virtual Filesystem) | `created-isolated` | Yes (unless `PATCH_DISABLE_COMMAND_EXECUTION=true`) | `process-temp-workspace` | Materializes stored files into an isolated temp directory under `os.tmpdir()`, runs shell-free commands with scrubbed env, and cleans up after exit. |
| **GITHUB** (Read-Only App Integration) | `github-snapshot` | No (`readOnlyOnly: true`) | None | GitHub writes/pushes/commits are disabled. Preserves branch context; no snapshot runner provisioned yet. |

## Security Boundaries

- **Shell-free execution**: Processes are spawned with `shell: false` using validated `[executable, ...args]`.
- **Blocked commands**: Shells (`sh`, `bash`, `cmd`, `powershell`, `pwsh`), privilege escalation (`sudo`, `su`, `runas`), destructive OS tools (`rm`, `rmdir`, `del`, `dd`, `mkfs`, `format`), network utilities (`curl`, `wget`, `ssh`, `nc`), credential/env dumpers (`env`, `printenv`, `set`), inline evaluators (`node -e`, `python -c`), git write/remote ops (`push`, `commit`, `reset`, `clone`), and package installs (`npm install`, `pnpm add`, `npx` remote tools).
- **Environment scrubbing**: Only safe OS/PATH variables are forwarded; `DATABASE_URL`, `BETTER_AUTH_SECRET`, API keys, and OAuth secrets are never exposed.
- **Output scrubbing**: Known secret values and token patterns are redacted before streaming or persisting.
- **Server-side approval**: Mutating commands (`npm run build`, `npm run lint`, `npm test`, etc.) always start in `AWAITING_APPROVAL`. Client-supplied `approved: true` flags are ignored. Execution requires a DB-backed approval record created via `POST .../approve`.
- **Limits**:
  - Default timeout: 30s (min 1s, max 120s).
  - Max output: 128 KB per stream (`stdout` and `stderr`).
  - Max concurrent executions per user: 2.
  - Max materialized files: 500 (15 MB total).

## Deployment Notes & Known Limitations

- `CreatedIsolatedExecutionProvider` uses **process-level temporary workspace isolation** (`os.tmpdir()`), NOT a hardware VM or container sandbox. For untrusted multi-tenant public deployments, run PATCH with `PATCH_DISABLE_COMMAND_EXECUTION=true` or attach a container/microVM runner.
- Generated files inside the temp workspace are discarded after execution and do not overwrite database files automatically.
- Browser-based **Local Projects** require a future authenticated local execution bridge daemon to run real OS commands.
- **GitHub Projects** remain strictly read-only.
