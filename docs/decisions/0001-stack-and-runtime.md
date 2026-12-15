# 0001 — Stack, runtime and packaging

- **Status:** Accepted
- **Date:** 2026-12-15

## Context

envguard is a CLI plus library that validates `.env` files against a schema, detects drift and leaked secrets, generates typed accessors, and ships a GitHub Action and pre-commit hook. Constraints: zero or near-zero runtime dependencies, $0 budget, MVP in 2–3 weeks of part-time work, portfolio quality (it must really work), and the schema should be writable in TypeScript.

## Options considered

### A. Language / runtime
1. **TypeScript on Node.js (chosen).** The target users are Node/TS developers; the library half (`createEnv` with type inference) only makes sense in TS; Node's standard library covers argument parsing (`util.parseArgs`), file IO, child processes and URL parsing.
2. Rust or Go single binary (like dotenv-linter / gitleaks). Faster and easy to distribute, but cannot give TypeScript type inference for runtime accessors, and loading an `env.schema.ts` would need an embedded JS engine. Rejected.

### B. Validation approach
1. **Own small builder DSL compiled to a plain JSON model (chosen).** Keeps zero dependencies, and the JSON form and the TS form share one model, so every rule is tested once.
2. Zod / Valibot / Standard Schema. Excellent inference, but adds a runtime dependency (Zod) or forces users to bring one, and the JSON-file form would need a separate path. Rejected for the MVP; a Standard Schema adapter is a possible stretch.

### C. Loading `env.schema.ts` without a dependency
1. **Native type stripping (chosen).** Node 22.18+ and 23.6+ run erasable TypeScript directly. The loader `import()`s the file; on older Node it fails with a clear message suggesting `.mjs`/`.json` or `node --import tsx`.
2. Bundle esbuild/tsx. Works on every Node version but adds a large dependency. Rejected.

A user schema does `import { defineSchema, e } from "envguard"`. When the CLI runs from a place where `envguard` is not in the user's `node_modules` (the GitHub Action), a tiny resolve hook registered with `node:module.register()` maps the bare specifier `envguard` to the running copy. This is about 20 lines and has its own tests.

### D. Node version floor
The idea said Node 20+. Node 20 reached end-of-life on 2026-04-30, and Vitest 5 (current) requires Node `^22.12 || ^24 || >=26`. **Decision: `engines.node >=22.12`, CI matrix 22 / 24 / 26.** This is flagged to the owner as a decision; reverting to Node 20 would mean pinning Vitest 3.x.

### E. Build and source style
- **Source uses only erasable TS syntax** (`erasableSyntaxOnly: true`: no `enum`, `namespace` or parameter properties) and relative imports with `.ts` extensions (`allowImportingTsExtensions` + `rewriteRelativeImportExtensions`).
- Consequence 1: `tsc` emits `dist/*.js` + `.d.ts` for the package (no bundler).
- Consequence 2: the GitHub Action runs `node src/cli.ts` directly on Node 24 — no committed `dist/`, no build step in the Action.
- TypeScript 5.9.x is pinned. TypeScript 7 (native) exists but is newer; upgrading is a later, separate task.

### F. Tooling (all dev-only, all free)
| Tool | Purpose |
|---|---|
| typescript 5.9 | Type checking and emit |
| vitest 5 + @vitest/coverage-v8 | Unit/integration tests, coverage thresholds |
| @types/node | Node typings |
| @biomejs/biome 2 | Lint + format in one binary (instead of ESLint + Prettier) |

### G. Distribution
- **GitHub Releases only for now.** A tag `v*` triggers a workflow that tests, builds, runs `npm pack` and attaches the tarball to a GitHub Release. Users install the tarball URL.
- npm registry publishing is **not approved**; it is a later manual step for the owner (stretch FR-S9).
- No hosting is needed: envguard is a CLI/library with no server component. Docs live in the README; GitHub Pages (free for public repos) is an option later.

## Decision

TypeScript (strict, ESM-only, erasable syntax) on Node ≥ 22.12, zero runtime dependencies, own schema DSL compiled to a JSON model, native type stripping for `.ts` schemas, `tsc` build, Vitest 5 tests, Biome lint, GitHub Actions CI, GitHub Releases for distribution.

## Consequences

- + Zero runtime dependencies; installs in seconds; tiny attack surface for a security-adjacent tool.
- + One schema model drives CLI, library and code generation.
- + Action needs no build artefacts in git.
- − `.ts` schemas need Node ≥ 22.18 (documented; `.mjs`/`.json` work everywhere).
- − Hand-written URL/email/format checks need careful tests (mitigated by table-driven tests).
- − Users on Node 20 are not supported (EOL).
