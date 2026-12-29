# Handoff

- **Goal:** Build envguard, a zero-dependency TypeScript CLI and library for `.env` validation, drift detection, secret scanning, and typed accessor generation.
- **State:** M0 to M9 are built on `t3/envguard-m0-m3`, version 0.1.0, not pushed and not released. Every milestone up to M7 has a review in `docs/progress/reviews/`, and its findings are fixed.
- **Last verified state:** 2026-12-29, the commit that adds the README: `npm run check`, `npm run coverage`, `npm run build`, and every command of the README in a new project with the packed file installed (Linux, Node.js 26).
- **Next action:** final review of the whole project (`docs/progress/reviews/final.md`), then the owner decides on the push.
- **Only GitHub can prove:** the CI workflow (Node.js 22 and 24, Windows), the Action and its annotations, the release workflow, and `docs/images/github-annotations.png`. T9.1 stays open for that picture.
- **Owner decides:** pushing the branch, the v0.1.0 tag, and the points under "Decisions needed" in the plan.
- **Blockers:** None.

## Milestone Board

| Milestone | Status |
|---|---|
| M0 — Setup & scaffolding | Done |
| M1 — Core parser & diagnostics | Done |
| M2 — Schema builders, JSON & loader | Done |
| M3 — Validation engine | Done |
| M4 — Drift and secrets | Done |
| M5 — Reporters and CLI | Done |
| M6 — Library, generator, init | Done |
| M7 — Hook and GitHub Action | Done; the Action has not run on GitHub |
| M8 — CI and release | Written; not run on GitHub |
| M9 — Demo and README | Done except the picture of the GitHub annotations |

## Plan Notes for Owner

- `T2.2`: `$schema` at the top level is allowed and ignored (editors add it).
- `T3.1`: `number` accepts decimal and exponent notation only (rejecting `0x`/`0b`/`0o` and surrounding whitespace).
