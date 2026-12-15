# Requirements — envguard

IDs are stable: never renumber or reuse one. Change a requirement only with the owner's approval and log it at the bottom.
Priority: **MVP** = in the first release (v0.1.0). **Stretch** = after the MVP.

## Functional — MVP

| ID | Requirement |
|---|---|
| FR-01 | Parse `.env` files: `KEY=VALUE`, optional `export ` prefix, single/double/backtick quotes, multi-line double-quoted values, `\n` `\t` `\"` escapes in double quotes, full-line and inline (` #`) comments, CRLF line endings, UTF-8 BOM. Every entry and error keeps its 1-based line and column. |
| FR-02 | Report parse errors (invalid key, unterminated quote, missing `=`) and duplicate keys with line numbers, without aborting the rest of the file. |
| FR-03 | Define a schema in TypeScript with builders (`defineSchema`, `e.string/int/number/boolean/url/port/email/enum/json`) and modifiers (`optional`, `default`, `secret`, `description`, `pattern`, `min`, `max`, `protocols`). |
| FR-04 | Define the same schema in JSON (`env.schema.json`); both forms compile to one internal model. Invalid schema files produce exit code 2 with a precise message. |
| FR-05 | Discover the schema automatically (`env.schema.ts`, `.mts`, `.mjs`, `.js`, `.json` in the working directory) or take `--schema <path>`. |
| FR-06 | Report **missing** required variables (EG001) and **extra** variables not in the schema (EG002; warning by default, error with `--strict`). |
| FR-07 | Report **wrong type/format** (EG003) per type: int, number, boolean (`true/false/1/0/yes/no`, case-insensitive), url (WHATWG `URL`, optional protocol allowlist), port (integer 1–65535), email (pragmatic regex), enum, json (`JSON.parse`), pattern, min/max (value for numbers, length for strings). |
| FR-08 | Report **empty values** for required variables (EG004) and **duplicate keys** (EG005). |
| FR-09 | **Drift** between schema, `.env.example` and `.env`: schema key missing from example (EG010), example key not in schema (EG011), `.env` key not in example (EG012). |
| FR-10 | Validate the real process environment instead of a file (`check --from-process`). |
| FR-11 | **Secret detection** by known prefixes/patterns (EG020) and Shannon entropy (EG021); placeholder values (`changeme`, `xxx`, `<...>`, `your-…`, empty) are ignored; inline `# envguard-allow` suppresses a line. |
| FR-12 | Warn when a `.env` file (not `.env.example`) is tracked by git (EG022); error when a `.env.example` contains a real-looking secret (EG023). |
| FR-13 | `envguard scan [files…]` and `envguard scan --staged` (reads staged blobs via git) for secret findings. |
| FR-14 | Library: `createEnv(schema, { source })` returns a frozen object typed by inference; on failure throws `EnvValidationError` listing **all** problems. |
| FR-15 | `envguard generate --out <file>` writes a self-contained, dependency-free typed accessor (`env.ts`) from any schema. Output is deterministic (stable ordering) and has a "generated — do not edit" header. |
| FR-16 | `envguard init` drafts a JSON or TS schema from an existing `.env.example`, inferring types (port, int, boolean, url, string) and marking secret-looking names as `secret`. Never overwrites without `--force`. |
| FR-17 | Output formats `text` (default, coloured when TTY and `NO_COLOR` unset), `json`, `github` (workflow annotations with file and line). |
| FR-18 | Exit codes: `0` no errors, `1` validation/secret errors found, `2` usage or configuration error. Warnings alone exit 0 unless `--max-warnings` is exceeded. |
| FR-19 | GitHub Action (`action.yml`, composite) with inputs `schema`, `env-file`, `example`, `from-process`, `strict`, `scan`; it emits annotations and fails the job on errors. |
| FR-20 | Pre-commit hook: `envguard hook install` / `uninstall` (refuses to overwrite a foreign hook without `--force`), plus a `.pre-commit-hooks.yaml` for the pre-commit framework. |

## Functional — Stretch

| ID | Requirement |
|---|---|
| FR-S1 | Variable expansion (`${VAR}`, `${VAR:-default}`) in the parser. |
| FR-S2 | `generate --format dts` to augment `NodeJS.ProcessEnv`. |
| FR-S3 | SARIF output for GitHub code scanning. |
| FR-S4 | Published JSON Schema for `env.schema.json` editor autocompletion. |
| FR-S5 | Monorepo mode: several schema/env pairs from one config file. |
| FR-S6 | Per-environment files (`.env.production`, `.env.local`) with layered precedence. |
| FR-S7 | `--fix` for safe drift fixes (append missing keys to `.env.example` with placeholders). |
| FR-S8 | More secret patterns and a custom pattern list in config. |
| FR-S9 | npm registry publishing with provenance (manual, owner-approved). |

## Non-functional

| ID | Requirement | Target |
|---|---|---|
| NFR-01 | Zero runtime dependencies. | `dependencies` empty in `package.json`. |
| NFR-02 | Node.js support. | `engines.node >=22.12`; CI on 22, 24, 26. |
| NFR-03 | TypeScript, strict mode, ESM-only package with `.d.ts`. | `tsc --noEmit` clean. |
| NFR-04 | Tests with Vitest. | ≥ 85 % line coverage on `src/`, enforced in CI. |
| NFR-05 | Secret values never appear in any output, log, error message or JSON report. | Redaction test for every reporter and `EnvValidationError`. |
| NFR-06 | Performance. | `check` on a 1 000-line `.env` in < 200 ms on CI hardware. |
| NFR-07 | No network access at any time. | No `http`/`fetch` imports in `src/`. |
| NFR-08 | $0 cost: only free tiers and open-source tools. | GitHub Actions on a public repo; no paid services. |
| NFR-09 | Cross-platform. | Path handling via `node:path`; CRLF-safe parser; CI on ubuntu-latest and windows-latest (Node 24). |

## Open questions
- See "Decisions needed" in `docs/plans/IMPLEMENTATION_PLAN.md`.

## Change log
- 2026-12-15: Initial requirements. Node floor raised from 20 to 22.12 (Node 20 reached end-of-life in April 2026; Vitest 5 needs ≥22.12) — see ADR 0001.
