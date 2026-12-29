# Architecture — envguard

Status: design for MVP v0.1.0. Stack rationale: [ADR 0001](decisions/0001-stack-and-runtime.md). Requirement IDs (FR-xx / NFR-xx) refer to [REQUIREMENTS.md](REQUIREMENTS.md).

## 1. Overview

envguard is a set of **pure functions** (parse, validate, diff, scan, generate) wrapped by a thin **CLI** and a thin **runtime API**. All IO (files, git, stdout) lives at the edges so that the core is unit-testable with plain strings.

```
                 ┌───────────────┐
 env.schema.ts ─▶│ schema/load   │──▶ Schema (JSON model) ─────────────┐
 env.schema.json │ + json/compile│                                     │
                 └───────────────┘                                     ▼
 .env ─────────▶ parse/dotenv ──▶ ParsedFile ──┐            ┌──────────────────┐
 process.env ──────────────────────────────────┼──▶ Source ─▶ validate/validate │──▶ Diagnostic[] + values
                                               │            └──────────────────┘          │
 .env.example ─▶ parse/dotenv ──▶ ParsedFile ──┴──▶ drift/drift ──▶ Diagnostic[] ─────────┤
 files / staged blobs ─────────────────────────────▶ secrets/scan ─▶ Diagnostic[] ────────┤
 git ls-files ─────────────────────────────────────▶ secrets/git  ─▶ Diagnostic[] ────────┤
                                                                                          ▼
                                                  report/{text,json,github} ◀── report/redact
                                                                                          │
                                                                               stdout + exit code
 Schema ──▶ generate/accessor ──▶ env.ts         Schema + Source ──▶ runtime/create-env ──▶ typed frozen object
```

## 2. Components

| Module | Responsibility | IO? |
|---|---|---|
| `parse/dotenv.ts` | Tokenise a `.env` text into entries with positions; collect parse errors and duplicates. | No |
| `schema/model.ts` | Types for the internal schema model (`Schema`, `VarSpec`). | No |
| `schema/builders.ts` | `defineSchema` and `e.*` builders; produce `VarSpec` and carry TS types for inference. | No |
| `schema/json.ts` | Validate and compile a JSON schema document into `Schema`. | No |
| `schema/load.ts` | Discover and load a schema file (`import()` for TS/JS, `readFile` for JSON). | Yes |
| `schema/resolve-hook.ts` | `module.register` hook mapping the bare specifier `envguard` to the running package. | Yes |
| `validate/formats.ts` | Per-type coercion + checks (`coerce(spec, raw) → Result`). | No |
| `validate/validate.ts` | Apply a schema to a `Source`; missing/extra/empty/type rules. | No |
| `drift/drift.ts` | Three-way key comparison schema ↔ example ↔ env. | No |
| `secrets/patterns.ts` | Known-prefix regex catalogue. | No |
| `secrets/entropy.ts` | Shannon entropy and charset classification. | No |
| `secrets/scan.ts` | Scan text (env or arbitrary) for secret findings; placeholder + allow-comment handling. | No |
| `secrets/git.ts` | `git ls-files`, staged file list and staged blob reads via `child_process.execFile`. | Yes |
| `report/diagnostic.ts` | `Diagnostic` type, rule catalogue, sorting, summary counts. | No |
| `report/redact.ts` | `redact(value)` used by every reporter and error. | No |
| `report/text.ts`, `json.ts`, `github.ts` | Render diagnostics. | No (return strings) |
| `generate/accessor.ts` | Emit a self-contained typed `env.ts` from a schema. | No |
| `init/infer.ts` | Infer a draft schema from a parsed `.env.example`. | No |
| `runtime/create-env.ts` | `createEnv()` and `EnvValidationError`. | Reads `process.env` by default |
| `cli/main.ts` | `main(argv, io) → Promise<exitCode>`; dispatch to commands. | Via injected `io` |
| `cli/args.ts` | `util.parseArgs` wrappers and per-command option specs. | No |
| `cli/commands/*.ts` | `check`, `scan`, `generate`, `init`, `hook`. | Via `io` |
| `cli.ts` | `#!/usr/bin/env node` entry: builds real `io`, calls `main`, sets `process.exitCode`. | Yes |
| `index.ts` | Public library exports. | — |

## 3. Data model

```ts
// schema/model.ts
export type VarType = "string" | "int" | "number" | "boolean" | "url" | "port" | "email" | "enum" | "json";

export interface VarSpec {
  type: VarType;
  required: boolean;          // false when .optional() or a default is set
  default?: JsonValue;       // string, number or boolean; type "json" takes any JSON value
  secret: boolean;            // affects redaction and secret rules
  description?: string;
  pattern?: string;           // RegExp source (string/url/email only)
  min?: number;               // number: value; string-like: length
  max?: number;
  values?: readonly string[]; // enum only, non-empty, unique
  protocols?: readonly string[]; // url only, without ":" e.g. ["https"]
}

export interface Schema {
  vars: Record<string, VarSpec>;  // keys match /^[A-Za-z_][A-Za-z0-9_]*$/
  options: { strict: boolean };   // strict → extra vars are errors
}

// parse/dotenv.ts
export interface Entry { key: string; value: string; line: number; column: number; quoted: "none" | "single" | "double" | "backtick"; allow: boolean /* has # envguard-allow */ }
export interface ParsedFile { file: string; entries: Entry[]; diagnostics: Diagnostic[] }

// validate
export type Source =
  | { kind: "file"; parsed: ParsedFile }
  | { kind: "process"; env: Record<string, string | undefined> };

// report/diagnostic.ts
export type Severity = "error" | "warning";
export interface Diagnostic {
  code: RuleCode;           // "EG001" …
  severity: Severity;
  message: string;          // never contains a secret value
  key?: string;
  file?: string;            // relative to cwd, POSIX separators
  line?: number;            // 1-based
  column?: number;          // 1-based
  hint?: string;
}
```

### Rule catalogue (stable codes)

| Code | Name | Default severity | Source module |
|---|---|---|---|
| EG001 | missing-var | error | validate |
| EG002 | extra-var | warning (error if strict) | validate |
| EG003 | invalid-value | error | validate |
| EG004 | empty-value | error | validate |
| EG005 | duplicate-key | warning | parse |
| EG006 | parse-error | error | parse |
| EG010 | example-missing-key | warning | drift |
| EG011 | example-unknown-key | warning | drift |
| EG012 | env-undocumented-key | warning | drift |
| EG020 | secret-known-pattern | error | secrets |
| EG021 | secret-high-entropy | warning | secrets |
| EG022 | env-file-tracked | error | secrets/git |
| EG023 | secret-in-example | error | secrets |

## 4. Interfaces and API contracts

### 4.1 Library (public, `src/index.ts`)

```ts
export function defineSchema<const T extends Record<string, Builder<any, any>>>(vars: T, options?: { strict?: boolean }): TypedSchema<T>;
export const e: {
  string(): Builder<string, true>;
  int(): Builder<number, true>;
  number(): Builder<number, true>;
  boolean(): Builder<boolean, true>;
  url(opts?: { protocols?: string[] }): Builder<string, true>;
  port(): Builder<number, true>;
  email(): Builder<string, true>;
  enum<const V extends readonly [string, ...string[]]>(values: V): Builder<V[number], true>;
  json<T = unknown>(): Builder<T, true>;
};
// Builder<Out, Req> is immutable; every modifier returns a new builder:
//   .optional(): Builder<Out, false>    .default(v: Out): Builder<Out, true> (never undefined at runtime)
//   .secret() .description(s) .pattern(re) .min(n) .max(n) : same type
export type InferEnv<S> = /* { [K]: Out | (Req extends false ? undefined : never) } */;

export function parseDotenv(text: string, file?: string): ParsedFile;
export function compileJsonSchema(doc: unknown): Schema;          // throws SchemaError
export function loadSchema(path?: string, cwd?: string): Promise<Schema>; // throws SchemaError
export function validate(schema: Schema, source: Source): { ok: boolean; values: Record<string, unknown>; diagnostics: Diagnostic[] };
export function checkDrift(input: { schema: Schema; example?: ParsedFile; env?: ParsedFile | Record<string, string | undefined> }): Diagnostic[];
export function scanText(text: string, opts: { file: string; mode: "env" | "example" | "generic"; secretKeys?: Set<string> }): Diagnostic[];
export function generateAccessor(schema: Schema, opts?: { header?: boolean }): string;
export function createEnv<S extends TypedSchema<any>>(schema: S, opts?: { source?: Record<string, string | undefined> }): Readonly<InferEnv<S>>;
export class EnvValidationError extends Error { readonly diagnostics: Diagnostic[] }
export class SchemaError extends Error { readonly path?: string }
export function formatText(d: Diagnostic[], opts?: { color?: boolean }): string;
export function formatJson(d: Diagnostic[]): string;
export function formatGithub(d: Diagnostic[]): string;
```

`TypedSchema<T>` is a `Schema` with a phantom type field, so it can be passed anywhere a `Schema` is accepted.

### 4.2 CLI contract

```
envguard check    [--schema P] [--env P=.env] [--example P=.env.example] [--from-process]
                  [--strict] [--no-drift] [--no-secrets] [--format text|json|github] [--max-warnings N] [--quiet]
envguard scan     [files...] [--staged] [--format ...]
envguard generate [--schema P] --out P [--check]       # --check: exit 1 if the file is stale (for CI)
envguard init     [--example P=.env.example] [--format ts|json] [--out P] [--force]
envguard hook     install|uninstall [--force]
envguard --version | --help | <command> --help
```

- Missing `--env` file: EG001 for each required var is still reported; a notice says the file was not found. Missing `--example`: drift checks skipped with a notice (not an error).
- Exit codes: `0` = no errors (and warnings ≤ `--max-warnings`, default unlimited); `1` = at least one error or too many warnings; `2` = usage error, unreadable/invalid schema, unknown command or flag.
- `stdout` carries the report; `stderr` carries notices and usage errors. `--format json` prints exactly one JSON document: `{ "version": 1, "summary": { "errors": n, "warnings": n }, "diagnostics": Diagnostic[] }`.
- `github` format prints one line per diagnostic: `::error file=.env,line=3,col=1,title=EG003 invalid-value::PORT must be an integer between 1 and 65535`.
- `io` is injected: `interface Io { cwd: string; env: Record<string,string|undefined>; stdout(s: string): void; stderr(s: string): void; readFile(p): Promise<string|null>; writeFile(p, s): Promise<void>; git: GitPort; isTTY: boolean }`.

### 4.3 JSON schema file format

```json
{
  "strict": false,
  "vars": {
    "PORT":         { "type": "port", "default": 3000, "description": "HTTP port" },
    "NODE_ENV":     { "type": "enum", "values": ["development", "test", "production"], "default": "development" },
    "DATABASE_URL": { "type": "url", "protocols": ["postgres", "postgresql"], "secret": true },
    "SENTRY_DSN":   { "type": "url", "optional": true }
  }
}
```

Rules: unknown top-level or per-var properties are errors (catch typos); `default` must itself validate against the spec by the same rules as a value from a file (JSON may write a numeric default as text, `"3000"`; it is stored as a number); `values` required for and only allowed on `enum`; `protocols` only on `url`; `min ≤ max`.

### 4.4 GitHub Action (`action.yml`, composite)

Inputs: `schema` (auto), `env-file` (`.env`), `example` (`.env.example`), `from-process` (`false`), `strict` (`false`), `scan` (`true`: also runs `scan` over tracked `.env*` files), `working-directory` (`.`). Steps: `actions/setup-node` (Node 24) → `node "$GITHUB_ACTION_PATH/src/cli.ts" check --format github …`. No build step: source is directly executable (ADR 0001 §E).

### 4.5 Pre-commit hook

`hook install` writes `.git/hooks/pre-commit` (resolved via `git rev-parse --git-path hooks`) containing a marker line `# envguard-hook v1` and:
```sh
#!/bin/sh
# envguard-hook v1
npx --no-install envguard scan --staged || exit 1
```
It refuses to overwrite a hook without the marker unless `--force`. `uninstall` removes only a hook carrying the marker. `.pre-commit-hooks.yaml` exposes id `envguard-scan` (`language: node`, `entry: envguard scan --`, `pass_filenames: true`).

## 5. Key algorithms

- **Parser:** single pass over characters with a small state machine (`key`, `afterKey`, `value`, `quoted(kind)`, `comment`). File keys must match `^[A-Za-z_][A-Za-z0-9_.-]*$` (dotenv accepts dots and dashes); schema keys are stricter and must be shell identifiers `^[A-Za-z_][A-Za-z0-9_]*$`. Double quotes process escapes `\n \r \t \\ \"`; single quotes and backticks are literal. Unquoted values are trimmed and cut at ` #`. A value starting with a quote that never closes → EG006 at the opening line; parsing resumes at the next line.
- **Coercion:** `coerce(spec, raw: string) → { ok: true, value } | { ok: false, reason }`. A default applies when the key is absent or its value is empty. An empty value of a required variable without a default is EG004.
- **Drift:** set operations on key sets; each diagnostic points at the line in the file where the key lives (or at line 1 of the file where it is missing).
- **Secrets:** for each value: skip if `allow`, empty, or placeholder (`/^(changeme|change_me|xxx+|todo|placeholder|example|dummy|test|secret|password)$/i`, `/^<.*>$/`, `/^\$\{.*\}$/`, `/^your[-_]/i`). Then (1) known patterns: `AKIA[0-9A-Z]{16}`, `ghp_[A-Za-z0-9]{36}`, `github_pat_[A-Za-z0-9_]{82}`, `gh[ousr]_[A-Za-z0-9]{36}`, `sk_live_[A-Za-z0-9]{24,}`, `rk_live_…`, `xox[abprs]-[A-Za-z0-9-]{10,}`, `AIza[0-9A-Za-z_-]{35}`, `sk-ant-[A-Za-z0-9_-]{20,}`, `sk-(proj-)?[A-Za-z0-9_-]{20,}`, `-----BEGIN [A-Z ]*PRIVATE KEY-----`, `eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.` (JWT); (2) entropy: length ≥ 20 and Shannon entropy ≥ 4.5 bits/char for base64-like charsets, or length ≥ 32 and ≥ 3.0 for hex. In `example` mode any finding is EG023. In `generic` mode (scan of arbitrary files) only patterns + entropy on `KEY=VALUE`/`key: value` assignment right-hand sides with secret-ish key names (`/(SECRET|TOKEN|KEY|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|API)/i`) are checked, to keep false positives low. The key is the last name on the left side, so declarations count too: `const token = "…"`, `const apiKey: string = "…"`, `API_KEY := "…"`, `ENV API_KEY=…`, `- API_KEY=…` and `{ token: "…" }`. Text in braces after a secret-looking name is also checked as a whole (`apiKey={"…"}`).
- **Generated accessor:** emits an `Env` interface, inline coercer functions for only the types used, a `loadEnv(source = process.env): Env` that collects all errors and throws one `Error` with redacted messages, and `export const env = loadEnv()`. Keys are emitted sorted; output ends with a newline; content hash comment allows `generate --check`.

## 6. Error handling

| Situation | Behaviour |
|---|---|
| Validation problems | Never thrown inside the core; returned as `Diagnostic[]`. |
| Invalid schema (bad JSON, unknown type, bad default, file not found, TS load failure) | `SchemaError` with file path and JSON pointer / key; CLI prints to stderr, exit 2. |
| `.ts` schema on Node < 22.18 | `SchemaError` with hint: use `env.schema.mjs`/`.json` or run with `node --import tsx`. |
| Unknown flag / command | Usage to stderr, exit 2. |
| `git` missing or not a repo | Git-based rules are skipped with a stderr notice; not a failure (except `scan --staged`, which exits 2). |
| Unexpected exception | Caught in `cli.ts`; prints `envguard: internal error` + message (no stack unless `ENVGUARD_DEBUG=1`); exit 2. |
| `createEnv` failure | Throws `EnvValidationError` whose `message` lists every problem, redacted. |

## 7. Security model

- **Threats addressed:** accidental commit of secrets in env files; real secrets copied into `.env.example`; misconfiguration reaching production.
- **Redaction (NFR-05):** values are never echoed for keys marked `secret` or for any EG02x finding, in reports and in `createEnv` errors. `redact(v)` returns `"<redacted:N chars>"`; for non-secret invalid values the message shows the value truncated to 40 chars, unless it matches a known pattern, looks random or is a URL with credentials; then it is left out. The generated accessor has no patterns, so it shows only values of up to 14 characters. Text without a readable key (EG006) is not repeated when it looks like a secret or a URL. One test per reporter asserts a planted secret string does not appear in output.
- **No network (NFR-07)** and **no telemetry**.
- **Child processes:** only `git`, via `execFile` with an argument array (no shell), fixed arguments, and paths passed after `--`.
- **Schema loading executes user code** (`import()` of `env.schema.ts`). This is equivalent to running the project's own code; documented in the README. JSON schemas are never executed.
- **ReDoS:** user `pattern` regexes run only against env values (bounded by line length 64 KiB; longer lines are EG006). Built-in patterns are anchored, linear regexes.
- **Hook safety:** never overwrites a foreign hook without `--force`; writes with mode 0755.
- **Supply chain:** zero runtime deps; lockfile committed; CI uses `npm ci`; third-party actions pinned to major versions from `actions/*` only.

## 8. Directory layout to build

```
envguard/
├─ src/
│  ├─ index.ts
│  ├─ cli.ts
│  ├─ cli/{main.ts,args.ts,io.ts}
│  ├─ cli/commands/{check.ts,scan.ts,generate.ts,init.ts,hook.ts}
│  ├─ parse/dotenv.ts
│  ├─ schema/{model.ts,builders.ts,json.ts,load.ts,resolve-hook.ts}
│  ├─ validate/{formats.ts,validate.ts}
│  ├─ drift/drift.ts
│  ├─ secrets/{patterns.ts,entropy.ts,scan.ts,git.ts}
│  ├─ report/{diagnostic.ts,redact.ts,text.ts,json.ts,github.ts}
│  ├─ generate/accessor.ts
│  ├─ init/infer.ts
│  └─ runtime/create-env.ts
├─ test/                      # mirrors src/, *.test.ts
│  ├─ fixtures/               # .env samples, schemas, fake (non-working) secrets
│  └─ helpers/{memory-io.ts,temp-git.ts}
├─ examples/demo/             # broken .env + schema used for README screenshots
├─ action.yml
├─ .pre-commit-hooks.yaml
├─ .github/workflows/{ci.yml,release.yml,action-selftest.yml}
├─ package.json  tsconfig.json  tsconfig.build.json  vitest.config.ts  biome.json
└─ README.md  LICENSE  AGENTS.md  docs/
```

## 9. Testing strategy

- **Unit tests (Vitest)** for every pure module, table-driven where possible (formats, patterns, parser cases).
- **CLI tests** call `main(argv, memoryIo)` in-process with an in-memory `Io` and a fake `GitPort`; assert stdout, stderr and exit code. A small set of **end-to-end tests** spawns `node src/cli.ts` in a temp directory (and a real temp git repo for hook/staged tests; skipped if `git` is absent).
- **Snapshot tests** only for generated accessor output and text reporter (reviewed, stable).
- **Type tests** with `expectTypeOf` (Vitest) for `InferEnv` / `createEnv`.
- **Redaction tests** for every output path (NFR-05).
- **Fixtures with fake secrets** are built at runtime by string concatenation (e.g. `"AKIA" + "X".repeat(16)`) so the repository itself never contains secret-shaped strings that trip scanners.
- **Coverage** via `@vitest/coverage-v8`, thresholds lines/functions 85 %, branches 80 %.
- **CI**: lint → typecheck → test+coverage on Node 22/24/26 (ubuntu) and Node 24 (windows) → build → `npm pack --dry-run` → Action self-test against `examples/demo`.
