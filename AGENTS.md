# AGENTS.md — envguard

Instructions for the coding agent implementing envguard.

## Read first
1. `docs/plans/IMPLEMENTATION_PLAN.md` — the ordered task list. This is your work queue.
2. `docs/ARCHITECTURE.md` — interfaces, data model, rule codes, security model. Treat the contracts as binding.
3. `docs/REQUIREMENTS.md` — requirement IDs referenced by the plan.
4. `docs/decisions/` — accepted decisions. Do not contradict an Accepted ADR; if a task cannot be done without doing so, stop and propose a new ADR instead.

## How to work
- Work **milestone by milestone, task by task, in plan order**. Do not start a task until the previous one meets its Definition of Done.
- Every change ships with **unit tests**. Use the exact test names listed in the task.
- Before ticking a task, run its **Acceptance command** and `npm run check`. Both must pass.
- Tick the task's checkbox in `docs/plans/IMPLEMENTATION_PLAN.md` in the same commit that completes it. Keep the checklist accurate at all times.
- One commit per task, message `feat(<area>): <task id> <summary>` (or `chore`/`ci`/`docs`/`test`).
- If a plan detail is wrong or ambiguous, make the smallest reasonable choice, note it under the task as `> Note:` and continue. Change public contracts in `docs/ARCHITECTURE.md` only with a matching note.

## Commands
- Setup: `npm ci`
- Lint + typecheck + test: `npm run check`
- Tests only: `npm test` (single file: `npx vitest run <path>`)
- Coverage: `npm run coverage`
- Build: `npm run build`
- Run the CLI from source: `node src/cli.ts <command>` (Node ≥ 22.18)

## Rules
- **Zero runtime dependencies.** Dev dependencies only from ADR 0001 unless a task says otherwise.
- TypeScript strict, ESM, erasable syntax only (no `enum`, `namespace`, parameter properties); relative imports use `.ts` extensions.
- Core modules stay pure; IO goes through the injected `Io` / `GitPort`.
- **No secrets** in code, tests, fixtures or docs. Build fake secret samples at runtime by string concatenation.
- Never print secret values: every output path goes through `report/redact.ts`.
- No network calls, no telemetry.
- **Free tiers only.** No paid services, nothing that needs a credit card.
- No personal or machine-specific paths, usernames or emails in any committed file.
- Do not publish to npm. Releases are GitHub Releases only.
