# Implementation plan — envguard MVP (v0.1.0)

Read first: [ARCHITECTURE.md](../ARCHITECTURE.md) (contracts), [REQUIREMENTS.md](../REQUIREMENTS.md) (IDs), [ADR 0001](../decisions/0001-stack-and-runtime.md) (stack).

**Budget:** ≈ 52 hours ≈ 2.5 weeks at ~20 h/week part-time. Work milestones in order; tasks inside a milestone in order unless marked parallel-safe.

| Milestone | Scope | Est. hours |
|---|---|---|
| M0 | Scaffold and tooling | 3 |
| M1 | `.env` parser | 5 |
| M2 | Schema: model, builders, JSON, loader | 8 |
| M3 | Validation engine and formats | 6 |
| M4 | Drift and secret detection | 7 |
| M5 | Reporters and CLI (`check`, `scan`) | 7 |
| M6 | Runtime `createEnv`, `generate`, `init` | 6 |
| M7 | Pre-commit hook and GitHub Action | 4 |
| M8 | CI and GitHub Release | 3 |
| M9 | Demo and README screenshots | 3 |
| | **MVP total** | **52** |

## Conventions for every task

- **Standard DoD** (applies to every task in addition to its own): the named tests exist and pass; `npm run check` (= `biome check . && tsc --noEmit && vitest run`) is green; no `any` in public types; no new runtime dependency; no secret-shaped literals in the repo (build fake secrets by concatenation); the task's checkbox is ticked in this file in the same commit.
- Test files mirror source: `src/x/y.ts` → `test/x/y.test.ts`.
- Test names below are the exact `it(...)` titles to use.
- Commit per task: `feat(<area>): <task id> <summary>` (or `chore`/`ci`/`docs`).

---

## M0 — Scaffold and tooling (3 h)

### [x] T0.1 Project skeleton
- **Files:** `package.json`, `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`, `biome.json`, `src/index.ts`, `src/cli.ts`, `test/smoke.test.ts`, `package-lock.json`.
- **Behaviour:**
  - `package.json`: `"name": "envguard"`, `"type": "module"`, `"engines": {"node": ">=22.12"}`, `"bin": {"envguard": "dist/cli.js"}`, `"exports": {".": {"types": "./dist/index.d.ts", "import": "./dist/index.js"}}`, `"files": ["dist", "action.yml", "README.md", "LICENSE"]`, `"dependencies": {}`.
  - Scripts: `build` (`tsc -p tsconfig.build.json`), `typecheck` (`tsc --noEmit`), `lint` (`biome check .`), `format` (`biome format --write .`), `test` (`vitest run`), `coverage` (`vitest run --coverage`), `check` (lint && typecheck && test).
  - devDependencies: `typescript@~5.9.3`, `vitest@^5`, `@vitest/coverage-v8@^5`, `@types/node@^22`, `@biomejs/biome@^2`.
  - `tsconfig.json`: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `module`/`moduleResolution` `nodenext`, `target es2023`, `erasableSyntaxOnly`, `allowImportingTsExtensions`, `rewriteRelativeImportExtensions`, `verbatimModuleSyntax`, `noEmit` (build config overrides: `noEmit false`, `outDir dist`, `declaration true`, `rootDir src`).
  - `vitest.config.ts`: coverage provider v8, include `src/**`, exclude `src/cli.ts`, thresholds lines 85 / functions 85 / branches 80.
  - `src/index.ts` exports `VERSION` (read from package.json at build time is not required: hard-code `"0.0.0"` and keep in sync in T8.2).
  - `src/cli.ts`: shebang `#!/usr/bin/env node`; prints `envguard <VERSION>` for `--version`.
- **Tests (`test/smoke.test.ts`):**
  - `exports a semver VERSION` — `VERSION` matches `/^\d+\.\d+\.\d+$/`.
  - `package has zero runtime dependencies` — reads `package.json`; `Object.keys(dependencies ?? {})` is empty (guards NFR-01).
  - `src is directly runnable by node` — spawns `node src/cli.ts --version`; exit code 0, stdout contains `envguard`.
- **Edge cases:** Windows path in spawn test (use `process.execPath`).
- **Acceptance:** `npm ci && npm run check && npm run build && node dist/cli.js --version`
- **DoD:** standard DoD; `dist/` contains `index.js`, `index.d.ts`, `cli.js`.

### [x] T0.2 Shared test helpers and diagnostics core
- **Files:** `src/report/diagnostic.ts`, `src/report/redact.ts`, `test/helpers/memory-io.ts`, `test/report/diagnostic.test.ts`, `test/report/redact.test.ts`.
- **Signatures:**
  - `type RuleCode = "EG001" | … | "EG023"`; `const RULES: Record<RuleCode, { name: string; severity: Severity }>` (table in ARCHITECTURE §3).
  - `diag(code, message, extra?): Diagnostic` — fills severity from `RULES`.
  - `sortDiagnostics(d): Diagnostic[]` — by file, line, column, code (stable).
  - `summarize(d): { errors: number; warnings: number }`.
  - `redact(value: string): string` → `<redacted:N chars>`; `preview(value: string, max = 40): string` → value truncated with `…`, newlines shown as `\n`.
- **Tests:**
  - `diag fills default severity from the rule table` — `diag("EG002", "x").severity === "warning"`.
  - `sortDiagnostics orders by file, line, column, code` — shuffled input → expected order; diagnostics without file sort last.
  - `summarize counts errors and warnings` — 2 errors + 1 warning → `{errors:2,warnings:1}`.
  - `redact never contains the input` — for 5 sample strings, output excludes the input and includes its length.
  - `preview truncates long values and escapes newlines` — 50-char value → 40 chars + `…`; `"a\nb"` → `a\\nb`.
- **Edge cases:** empty string to `redact` → `<redacted:0 chars>`; multibyte characters counted by code points.
- **Acceptance:** `npx vitest run test/report`
- **DoD:** standard DoD.

---

## M1 — `.env` parser (5 h) — FR-01, FR-02, FR-08 (duplicates)

### [x] T1.1 Tokeniser and entries
- **Files:** `src/parse/dotenv.ts`, `test/parse/dotenv.test.ts`, `test/fixtures/parse/*.env`.
- **Signature:** `parseDotenv(text: string, file = ".env"): ParsedFile` (types in ARCHITECTURE §3).
- **Behaviour:** state-machine parser per ARCHITECTURE §5. Strips UTF-8 BOM; normalises `\r\n` to `\n` while keeping line numbers; ignores blank lines and `#` comments; accepts `export KEY=…`; whitespace around `=` allowed; unquoted values trimmed and cut at the first ` #` (space-hash); `allow` true when the line's trailing comment contains `envguard-allow`.
- **Tests:**
  - `parses simple KEY=VALUE pairs with line numbers` — 3 lines → 3 entries, `line` 1..3, `column` 1.
  - `skips blank lines and full-line comments` — comments/blank lines produce no entries; line numbers of later entries are correct.
  - `accepts export prefix` — `export A=1` → key `A`, value `1`.
  - `trims unquoted values and strips inline comments` — `A = hello  # note` → `hello`.
  - `keeps hash inside unquoted value without preceding space` — `A=abc#def` → `abc#def`.
  - `single quotes are literal` — `A='x\ny # z'` → value `x\ny # z` (backslash kept).
  - `double quotes process escapes` — `A="a\nb\t\"c\""` → `a⏎b⇥"c"`.
  - `double-quoted values may span lines` — 3-line value → one entry, `line` = opening line; next entry line correct.
  - `backtick quotes are literal` — `` A=`it's "x"` `` → `it's "x"`.
  - `handles CRLF and BOM` — `﻿A=1\r\nB=2\r\n` → A=`1`, B=`2`.
  - `empty value is an empty string` — `A=` → `""`; `A=""` → `""`.
  - `marks envguard-allow lines` — `A=xyz # envguard-allow` → `allow: true`.
- **Edge cases:** last line without newline; `=` inside value (`A=b=c` → `b=c`); key with dots/dashes accepted; tab whitespace.
- **Acceptance:** `npx vitest run test/parse`
- **DoD:** standard DoD.

### [x] T1.2 Parse errors and duplicates
- **Files:** `src/parse/dotenv.ts`, `test/parse/dotenv-errors.test.ts`.
- **Behaviour:** EG006 for: line without `=`; invalid key; unterminated quote (reported at opening line, parsing resumes on the next line after the opening one); line > 64 KiB. EG005 (warning) for each repeated key, pointing to the later occurrence; message names the first line. `entries` keeps every occurrence in order; consumers use the exported `lastValue(parsed, key)` helper, which returns the last one (dotenv-compatible).
- **Tests:**
  - `reports a line without equals as EG006` — `JUSTAKEY` → 1 diagnostic EG006 line 1, no entry.
  - `reports an invalid key as EG006` — `1ABC=x` → EG006 with column 1.
  - `reports an unterminated double quote and keeps parsing` — `A="abc` then `B=2` → EG006 at line 1 and entry `B`.
  - `reports duplicate keys as EG005 warnings` — `A=1`,`A=2` → one EG005 at line 2, message contains `line 1`.
  - `lastValue returns the last occurrence` — returns `2`.
  - `rejects lines longer than 64 KiB` — EG006, no hang (test completes < 1 s).
- **Edge cases:** duplicate of a key that also has a parse error; three duplicates → two EG005.
- **Acceptance:** `npx vitest run test/parse`
- **DoD:** standard DoD; parser coverage ≥ 95 % lines.

---

## M2 — Schema (8 h) — FR-03, FR-04, FR-05

### [x] T2.1 Model and builders
> Note: `required` is `true` when `.default()` is set (per the T2.1 test table and edge case), rather than `false` as noted in the `ARCHITECTURE.md` §3 `VarSpec` comment.
- **Files:** `src/schema/model.ts`, `src/schema/builders.ts`, `test/schema/builders.test.ts`, `test/schema/builders.types.test.ts`.
- **Signatures:** as in ARCHITECTURE §4.1 (`defineSchema`, `e`, `Builder<Out, Req>`, `TypedSchema<T>`, `InferEnv<S>`). Builders are immutable classes/objects with a `toSpec(): VarSpec`.
- **Behaviour:** `defineSchema` validates keys (shell identifiers), validates defaults through the same coercion rules as T3.1 (implement a minimal `assertDefault` now; switch to `coerce` in T3.1), and returns `{ vars, options: { strict } }` with a phantom type.
- **Tests:**
  - `builders produce the expected VarSpec` — table: `e.port().default(3000)` → `{type:"port", required:true, default:3000, secret:false}`; similar for each type.
  - `optional sets required false` — `e.string().optional().toSpec().required === false`.
  - `modifiers do not mutate the original builder` — `const a=e.string(); a.secret(); a.toSpec().secret===false`.
  - `enum requires a non-empty unique list` — `e.enum([] as any)` throws; duplicates throw.
  - `defineSchema rejects non-identifier keys` — `"MY-KEY"` throws `SchemaError`.
  - `defineSchema rejects an invalid default` — `e.port().default(70000)` throws `SchemaError` naming the key.
  - `min greater than max throws` — `e.int().min(5).max(1)` throws.
  - (type test) `InferEnv maps builder outputs to TS types` — `expectTypeOf<InferEnv<typeof s>>()` equals `{PORT:number; MODE:"a"|"b"; NAME?:… }` per contract (optional → `| undefined`).
- **Edge cases:** `.default()` after `.optional()` makes it required-with-default; `.pattern()` on non-string types throws.
- **Acceptance:** `npx vitest run test/schema && npm run typecheck`
- **DoD:** standard DoD.

### [x] T2.2 JSON schema compiler
- **Files:** `src/schema/json.ts`, `test/schema/json.test.ts`, `test/fixtures/schemas/*.json`.
> Note: `$schema` at the top level is allowed and ignored (editors add it).
- **Signature:** `compileJsonSchema(doc: unknown, path?: string): Schema` throws `SchemaError` with `path` and a JSON pointer in the message.
- **Behaviour:** per ARCHITECTURE §4.3; `optional: true` → `required:false`; output is structurally identical to the builder output for the same definition.
- **Tests:**
  - `compiles a valid document` — fixture → expected `Schema`.
  - `JSON and builder forms compile to the same model` — deep-equal for an equivalent 6-var definition.
  - `rejects unknown types` — `{"type":"uuid"}` → error mentions `/vars/X/type`.
  - `rejects unknown properties to catch typos` — `"optinal": true` → error mentions `optinal`.
  - `rejects enum without values and values on non-enum` — two cases.
  - `rejects an invalid default` — `{"type":"int","default":"abc"}` → error.
  - `rejects non-object root and missing vars` — `[]`, `{}` → errors.
- **Edge cases:** `default` given as string for numeric types (`"3000"`) is accepted and coerced; empty `vars` object is valid.
- **Acceptance:** `npx vitest run test/schema`
- **DoD:** standard DoD.

### [x] T2.3 Schema loader and `envguard` self-resolution
- **Files:** `src/schema/load.ts`, `src/schema/resolve-hook.ts`, `test/schema/load.test.ts`, `test/fixtures/schemas/{ts,mjs,json}/`.
- **Signatures:** `findSchema(cwd: string, exists: (p: string) => boolean): string | null`; `loadSchema(path?: string, cwd = process.cwd()): Promise<Schema>`.
- **Behaviour:** discovery order `env.schema.ts`, `.mts`, `.mjs`, `.js`, `.json`. JS/TS: register resolve hook once (maps specifier `envguard` → this package's `src/index.ts` or `dist/index.js`, whichever is running), `import(pathToFileURL(p))`, take `default` export; accept a `TypedSchema` or a plain JSON-shaped object (passed to `compileJsonSchema`). `.ts` on Node without type stripping → `SchemaError` with the hint from ARCHITECTURE §6.
- **Tests:**
  - `findSchema follows the discovery order` — with `.json` and `.ts` present → `.ts`.
  - `findSchema returns null when nothing exists`.
  - `loads a JSON schema file` — fixture → `Schema`.
  - `loads an mjs schema that imports envguard without node_modules` — fixture in a temp dir with no `node_modules`; works through the hook.
  - `loads a ts schema on supported Node` — `it.runIf(process.features.typescript)`.
  - `wraps syntax errors in SchemaError with the file path` — broken JSON → message contains path.
  - `rejects a module without a default export`.
- **Edge cases:** relative `--schema` resolved against `cwd`; path with spaces; Windows drive letters (`pathToFileURL`).
- **Acceptance:** `npx vitest run test/schema`
- **DoD:** standard DoD.

---

## M3 — Validation engine (6 h) — FR-06, FR-07, FR-08, FR-10

### [x] T3.1 Format coercion
> Note: `number` accepts decimal and exponent notation only (rejecting `0x`/`0b`/`0o` and surrounding whitespace).
- **Files:** `src/validate/formats.ts`, `test/validate/formats.test.ts`.
- **Signature:** `coerce(spec: VarSpec, raw: string): { ok: true; value: unknown } | { ok: false; reason: string }`.
- **Behaviour:** per FR-07. `int`: `/^[+-]?\d+$/` and safe integer; `number`: finite `Number()` and not empty/whitespace; `boolean`: `true/false/1/0/yes/no/on/off` case-insensitive; `url`: `new URL()` succeeds, protocol in allowlist if given; `port`: int 1–65535; `email`: `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`; `enum`: exact match (case-sensitive); `json`: `JSON.parse`; then `pattern`, `min`, `max`. `reason` is human readable and never includes the raw value if `spec.secret`.
- **Tests (table-driven, one `it.each` per type):**
  - `int accepts integers and rejects decimals, blanks and unsafe values` — `"42"`,`"-1"` ok; `"4.2"`,`""`,`"9007199254740993"` fail.
  - `number accepts finite numbers only` — `"1e3"` ok; `"NaN"`,`"Infinity"`,`" "` fail.
  - `boolean accepts the documented spellings` — 12 spellings ok; `"maybe"` fails.
  - `url validates syntax and protocol allowlist` — `postgres://u@h/db` ok with `["postgres"]`; `http://x` fails with same allowlist; `"not a url"` fails.
  - `port accepts 1..65535` — `"0"`,`"65536"`,`"80a"` fail; `"443"` → `443`.
  - `email uses the pragmatic pattern` — `a@b.co` ok; `a@b`, `a b@c.d` fail.
  - `enum is case-sensitive` — `"prod"` vs `["Prod"]` fails with reason listing allowed values.
  - `json parses objects and reports syntax errors` — `{"a":1}` ok; `{a:1}` fails.
  - `min and max apply to numbers by value and strings by length`.
  - `pattern must match the whole value` — pattern `^[a-z]+$` against `abc1` fails.
  - `secret specs never echo the raw value in reasons` — for a failing secret value, `reason` excludes it.
- **Edge cases:** leading/trailing whitespace in raw (not trimmed for quoted values — coercion is given exactly the parsed value); `"+80"` for port is ok.
- **Acceptance:** `npx vitest run test/validate`
- **DoD:** standard DoD; replace `assertDefault` in builders with `coerce`.

### [x] T3.2 `validate()`
- **Files:** `src/validate/validate.ts`, `test/validate/validate.test.ts`.
- **Signature:** `validate(schema: Schema, source: Source, opts?: { strict?: boolean }): { ok: boolean; values: Record<string, unknown>; diagnostics: Diagnostic[] }`.
- **Behaviour:** For each schema key: absent → default (coerced) or EG001 if required, nothing if optional; present-but-empty → EG004 if required and no default, else treat as absent; otherwise `coerce` → EG003 on failure. Extra keys (in source, not in schema) → EG002 (error when `strict` from opts or schema). For `process` sources, extra-key checks are **off** (process env is full of unrelated vars). File sources carry `line`/`column`/`file` into diagnostics; also include the parser's diagnostics. `ok` = no error-severity diagnostics.
- **Tests:**
  - `reports missing required variables as EG001` — key absent → EG001 with `key`.
  - `applies defaults for absent keys` — `values.PORT === 3000`.
  - `treats empty required values as EG004` — `A=` → EG004 at its line.
  - `optional absent keys produce no diagnostics and undefined values`.
  - `reports invalid values with file and line` — `PORT=80a` at line 4 → EG003 line 4.
  - `extra keys are warnings by default and errors when strict`.
  - `process sources skip extra-key checks` — `{PATH:"/bin"}` → no EG002.
  - `includes parser diagnostics` — a parse error surfaces in the result.
  - `ok is false only when errors exist` — warnings only → `ok:true`.
- **Edge cases:** duplicate keys use last value; key present in schema and duplicated; schema with zero vars.
- **Acceptance:** `npx vitest run test/validate`
- **DoD:** standard DoD.

---

## M4 — Drift and secrets (7 h) — FR-09, FR-11, FR-12, FR-13

### [x] T4.1 Drift
- **Files:** `src/drift/drift.ts`, `test/drift/drift.test.ts`.
- **Signature:** `checkDrift({ schema, example?, env? }): Diagnostic[]`.
- **Behaviour:** EG010 for schema keys missing from example (file `example.file`, line 1); EG011 for example keys not in schema (at their line); EG012 for env-file keys not in example (at their line; skipped when `env` is a process record). No example → `[]`.
- **Tests:**
  - `reports schema keys missing from the example`.
  - `reports example keys unknown to the schema with their line`.
  - `reports env keys not documented in the example`.
  - `returns nothing when all three agree`.
  - `skips env-vs-example drift for process sources`.
  - `results are deterministic` — same input twice → deep-equal, sorted.
- **Edge cases:** example with duplicate keys counts once; key differing only by case is a different key.
- **Acceptance:** `npx vitest run test/drift`
- **DoD:** standard DoD.

### [x] T4.2 Entropy and patterns
- **Files:** `src/secrets/entropy.ts`, `src/secrets/patterns.ts`, `test/secrets/entropy.test.ts`, `test/secrets/patterns.test.ts`, `test/helpers/fake-secrets.ts`.
- **Signatures:** `shannonEntropy(s: string): number`; `charsetOf(s): "hex" | "base64" | "other"`; `isHighEntropy(s): boolean`; `const PATTERNS: readonly { id: string; label: string; re: RegExp }[]`; `matchKnownPattern(s): { id: string; label: string } | null`; `isPlaceholder(s): boolean`.
- **Behaviour:** thresholds per ARCHITECTURE §5. `fake-secrets.ts` builds one sample per pattern by concatenation at runtime.
- **Tests:**
  - `entropy of a repeated char is zero` — `"aaaa"` → 0.
  - `entropy of a uniform 16-symbol string is 4` — `"0123456789abcdef"` → 4 (±1e-9).
  - `classifies hex and base64 charsets`.
  - `flags random base64 tokens and ignores English words` — `crypto.randomBytes(30).toString("base64")` → true; `"correcthorsebatterystaple"` → false.
  - `every pattern matches its fake sample` — `it.each(PATTERNS)`.
  - `patterns do not match near-misses` — `AKIA` + 15 chars, `ghp_` + 35 chars → null.
  - `isPlaceholder recognises common placeholders` — `changeme`, `<token>`, `your-api-key`, `${VAR}`, `xxxx` → true; random token → false.
  - `all pattern regexes run in linear time on 64 KiB input` — each completes < 50 ms.
- **Edge cases:** UUIDs (hex with dashes, 36 chars) must not be flagged as high entropy — dedicated test `does not flag UUIDs`.
- **Acceptance:** `npx vitest run test/secrets`
- **DoD:** standard DoD.

### [x] T4.3 Secret scanning
> Note: `secretKeys` adds key names to the secret-ish key set in `generic` mode; entropy length/threshold limits remain unchanged.
- **Files:** `src/secrets/scan.ts`, `test/secrets/scan.test.ts`.
- **Signature:** `scanText(text, { file, mode, secretKeys? }): Diagnostic[]`; `scanParsed(parsed: ParsedFile, mode, secretKeys?): Diagnostic[]`.
- **Behaviour:** per ARCHITECTURE §5. `env` mode: EG020 for pattern match (error), EG021 for high entropy (warning). A `.env` file is meant to hold secrets and be git-ignored, so `env` mode is used only for env files that git tracks (see T4.4); untracked `.env` values are never reported. `example` mode: any finding → EG023. `generic` mode: assignment lines with secret-ish key names. Messages include key, rule label, file, line — never the value.
- **Tests:**
  - `flags a known pattern in an example file as EG023`.
  - `flags a high-entropy value in an example file as EG023`.
  - `ignores placeholders in example files`.
  - `respects envguard-allow comments`.
  - `generic mode only checks secret-ish assignments` — `API_KEY=<fake>` flagged; `README_TEXT=<fake>` not.
  - `generic mode reads yaml-style key: value lines`.
  - `findings never include the secret value` — serialise diagnostics; planted value absent.
- **Edge cases:** binary files (contains `\0`) skipped; files > 1 MiB skipped with a notice.
- **Acceptance:** `npx vitest run test/secrets`
- **DoD:** standard DoD.

### [x] T4.4 Git port
- **Files:** `src/secrets/git.ts`, `test/secrets/git.test.ts`, `test/helpers/temp-git.ts`.
- **Signatures:** `interface GitPort { isRepo(): Promise<boolean>; trackedFiles(glob: string[]): Promise<string[]>; stagedFiles(): Promise<string[]>; readStaged(path: string): Promise<string>; hooksDir(): Promise<string> }`; `createGit(cwd: string): GitPort` using `execFile("git", [...args, "--", ...paths])`; `trackedEnvFindings(git): Promise<Diagnostic[]>` → EG022 for tracked `.env`, `.env.*` except `.env.example`/`.env.sample`/`.env.template`.
- **Tests (`describe.runIf(hasGit)`):**
  - `detects a tracked .env file as EG022` — temp repo, commit `.env` → one EG022.
  - `ignores tracked .env.example`.
  - `lists staged added and modified files only` — deleted file excluded.
  - `reads staged content, not the working tree` — stage `A=1`, modify to `A=2` unstaged → `readStaged` returns `A=1`.
  - `isRepo is false outside a repository`.
  - `never invokes a shell` — spy on `execFile` options: `shell` is falsy.
- **Edge cases:** file names with spaces and unicode (use `-z` output parsing).
- **Acceptance:** `npx vitest run test/secrets`
- **DoD:** standard DoD.

---

## M5 — Reporters and CLI (7 h) — FR-05, FR-10, FR-13, FR-17, FR-18

### [x] T5.1 Reporters
- **Files:** `src/report/text.ts`, `src/report/json.ts`, `src/report/github.ts`, `test/report/reporters.test.ts`.
- **Signatures:** `formatText(d, { color })`, `formatJson(d)`, `formatGithub(d)` (ARCHITECTURE §4.2).
- **Behaviour:** text groups by file, shows `line:col  severity  CODE  message`, then a summary line `✖ 2 errors, 1 warning` / `✔ No problems found`; ANSI colour only when `color`. GitHub: escape `%`, `\r`, `\n` in messages and `,`/`:` in properties per the workflow-command spec.
- **Tests:**
  - `text output groups by file and ends with a summary`.
  - `text output has no ANSI codes when color is false`.
  - `json output matches the documented envelope` — parses; `version===1`; summary counts.
  - `github output emits one annotation per diagnostic with file and line`.
  - `github output escapes special characters` — message with `%` and newline.
  - `no reporter leaks a planted secret` — for each reporter, output excludes value.
- **Edge cases:** diagnostic without file → github `::warning::msg` with no properties.
- **Acceptance:** `npx vitest run test/report`
- **DoD:** standard DoD.

### [x] T5.2 CLI framework and `check`
- **Files:** `src/cli/main.ts`, `src/cli/args.ts`, `src/cli/io.ts`, `src/cli/commands/check.ts`, `src/cli.ts`, `test/cli/check.test.ts`, `test/helpers/memory-io.ts` (extend).
- **Signatures:** `main(argv: string[], io: Io): Promise<number>`; `runCheck(opts: CheckOptions, io: Io): Promise<number>`.
- **Behaviour:** per ARCHITECTURE §4.2. Pipeline: load schema → parse env (or process) → `validate` → `checkDrift` (unless `--no-drift`) → example secret scan + tracked env files (unless `--no-secrets`) → sort → report → exit code. Colour: `io.isTTY && !env.NO_COLOR && format==="text"`.
- **Tests:**
  - `exits 0 and prints success for a valid project`.
  - `exits 1 with EG001 and EG003 for a broken env`.
  - `exits 2 for an unknown flag and prints usage to stderr`.
  - `exits 2 when no schema can be found`.
  - `from-process validates io.env instead of a file`.
  - `strict turns extra keys into errors`.
  - `max-warnings fails when warnings exceed the limit`.
  - `no-drift and no-secrets disable those rule groups`.
  - `format json prints a single parseable document to stdout`.
  - `missing env file reports required vars and a notice` — stderr notice; exit 1.
  - `--version and --help work` (help lists all commands).
- **Edge cases:** `NO_COLOR=""` (present but empty still disables colour per no-color.org); unknown command → exit 2.
- **Acceptance:** `npx vitest run test/cli && node src/cli.ts check --schema test/fixtures/projects/valid/env.schema.json --env test/fixtures/projects/valid/.env`
- **DoD:** standard DoD.

### [x] T5.3 `scan` command
- **Files:** `src/cli/commands/scan.ts`, `test/cli/scan.test.ts`.
- **Behaviour:** `scan files…` → `scanText` per file (mode `example` for `*.example|sample|template` env files, `env` for other `.env*` files, `generic` otherwise) + EG022 when relevant; `--staged` reads staged blobs via `GitPort`. Exit 1 on any error.
- **Tests:**
  - `scans the given files and exits 1 on a finding`.
  - `chooses the scan mode from the file name`.
  - `staged mode scans staged content via the git port` — fake `GitPort`.
  - `staged mode outside a repository exits 2`.
  - `missing file argument is reported and exits 2`.
- **Edge cases:** zero staged files → exit 0 silently.
- **Acceptance:** `npx vitest run test/cli`
- **DoD:** standard DoD.

---

## M6 — Runtime, generate, init (6 h) — FR-14, FR-15, FR-16

### [x] T6.1 `createEnv`
- **Files:** `src/runtime/create-env.ts`, `test/runtime/create-env.test.ts`, `test/runtime/create-env.types.test.ts`.
- **Signature:** see ARCHITECTURE §4.1.
- **Behaviour:** `validate(schema, {kind:"process", env: source ?? process.env})`; on errors throw `EnvValidationError` (message: `Invalid environment:\n  - PORT: must be …` one line per error, redacted); returns `Object.freeze(values)`; warnings ignored.
- **Tests:**
  - `returns typed, coerced values` — `PORT` is number 8080.
  - `throws one error listing every problem` — 3 problems → message has 3 bullet lines; `diagnostics.length===3`.
  - `error message never contains secret values`.
  - `result is frozen` — assignment throws in strict mode.
  - `defaults to process.env` — `vi.stubEnv`.
  - (type) `createEnv infers optional keys as possibly undefined`.
- **Edge cases:** schema object not created by `defineSchema` (plain `Schema`) → values typed as `Record<string, unknown>`.
- **Acceptance:** `npx vitest run test/runtime && npm run typecheck`
- **DoD:** standard DoD.

### [x] T6.2 `generate`
- **Files:** `src/generate/accessor.ts`, `src/cli/commands/generate.ts`, `test/generate/accessor.test.ts`, `test/cli/generate.test.ts`.
- **Signature:** `generateAccessor(schema: Schema): string`.
- **Behaviour:** ARCHITECTURE §5. Header `// Generated by envguard <VERSION> — do not edit. hash:<sha256-12>`; erasable TS only; no imports. `--check` compares with the file on disk ignoring nothing; exit 1 if stale or missing.
- **Tests:**
  - `output is deterministic and sorted by key` — two schemas with different key order → identical output.
  - `output matches snapshot for the demo schema`.
  - `generated module type-checks and validates at runtime` — write to temp dir, `import()` it with a stubbed env (Node type stripping; `runIf(process.features.typescript)`), assert typed values and thrown error for a bad value.
  - `only includes coercers for used types`.
  - `generate --check exits 1 when the file is stale and 0 when fresh`.
- **Edge cases:** description containing `*/` is escaped in JSDoc; enum values with quotes escaped via `JSON.stringify`.
- **Acceptance:** `npx vitest run test/generate test/cli`
- **DoD:** standard DoD.

### [x] T6.3 `init`
> Note: `inferSchema` accepts an optional `rawText?: string` parameter to extract preceding comment lines since `ParsedFile` does not store comments.
- **Files:** `src/init/infer.ts`, `src/cli/commands/init.ts`, `test/init/infer.test.ts`, `test/cli/init.test.ts`.
- **Signatures:** `inferSchema(parsed: ParsedFile): Schema`; `renderSchemaTs(schema): string`; `renderSchemaJson(schema): string`.
- **Behaviour:** infer per FR-16: name ends with `PORT` and value int → `port`; `true/false` → boolean; int → int; parses as URL with `://` → url; else string. Name matches secret-ish regex → `secret: true`. Every key is `required: true` and no defaults are inferred (example values are placeholders); add `description` from the preceding comment line if any.
- **Tests:**
  - `infers port, boolean, int, url and string`.
  - `marks secret-ish names as secret`.
  - `uses the preceding comment as description`.
  - `rendered TS and JSON compile back to the same schema` — `compileJsonSchema(JSON.parse(renderSchemaJson(s)))` deep-equals `s`.
  - `refuses to overwrite an existing schema without --force` — exit 2.
- **Edge cases:** example missing → exit 2 with message; keys that are not shell identifiers are skipped with a notice.
- **Acceptance:** `npx vitest run test/init test/cli`
- **DoD:** standard DoD.

---

## M7 — Hook and GitHub Action (4 h) — FR-19, FR-20

### [x] T7.1 `hook install|uninstall` and pre-commit framework
- **Files:** `src/cli/commands/hook.ts`, `.pre-commit-hooks.yaml`, `test/cli/hook.test.ts`.
- **Behaviour:** ARCHITECTURE §4.5; hooks dir via `git rev-parse --git-path hooks` (respects `core.hooksPath`); file mode 0755 (skip chmod assertion on Windows).
- **Tests:**
  - `installs an executable hook with the marker` (temp git repo).
  - `refuses to overwrite a foreign hook without force` — exit 2, file unchanged.
  - `overwrites a foreign hook with force`.
  - `install is idempotent`.
  - `uninstall removes only an envguard hook`.
  - `installed hook blocks a commit containing a staged secret` — end-to-end: `git commit` exits non-zero (uses `node src/cli.ts` in the hook via an env override `ENVGUARD_BIN` for tests).
- **Edge cases:** not a git repo → exit 2.
- **Acceptance:** `npx vitest run test/cli/hook.test.ts`
- **DoD:** standard DoD.

> Note: The command inside the hook is a parameter of `renderHook`, not the environment variable `ENVGUARD_BIN`: a variable would let the surroundings decide what an installed hook runs. Only the tests pass another command.
> Note: A hook that carries the marker but was changed by hand is kept unless `--force` is given, for `install` and `uninstall`. A foreign hook, a symbolic link or a folder is never removed.
> Note: `package.json` gets a `prepare` script (`npm run build`). The pre-commit framework installs from a clone of this repository, which has no `dist/`.
> Note: The entry of the framework hook is `envguard scan --`, so a staged file whose name starts with a dash is read as a file and not as an option.

### [x] T7.2 Composite GitHub Action
- **Files:** `action.yml`, `.github/workflows/action-selftest.yml`, `examples/demo/{env.schema.json,.env.example,.env.ci}`.
- **Behaviour:** ARCHITECTURE §4.4. Inputs map 1:1 to CLI flags; runs with `--format github`. Self-test workflow uses `uses: ./` twice: once on a valid fixture (must pass) and once on the broken demo with `continue-on-error: true` followed by a step asserting the previous step's `outcome == 'failure'`.
- **Tests:** `test/action.test.ts`:
  - `action inputs map to cli flags` — parse `action.yml` with a tiny YAML subset reader **or** assert by string search that each input name appears in the run command.
  - `action runs src/cli.ts directly` — run command contains `src/cli.ts`.
- **Edge cases:** `working-directory` with spaces (quote in the script).
- **Acceptance:** `npx vitest run test/action.test.ts` locally; self-test workflow green on GitHub after push.
- **DoD:** standard DoD + self-test workflow green.

> Note: The self-test workflow has not run on GitHub yet: UNVERIFIED until the first push. The script of the action runs here in `test/action.test.ts`.
> Note: A tracked `.env.ci` is a finding by itself (EG022), so the workflow validates a copy outside git. The copy is also its own example file, because the demo's `.env.example` holds a fake secret on purpose (T9.1).
> Note: With `--format github` the paths are written from `GITHUB_WORKSPACE`, so that annotations land on the right file when `working-directory` is a subfolder.

---

## M8 — CI and GitHub Release (3 h) — NFR-02, NFR-04, NFR-08

No hosting target is needed: envguard has no server component. GitHub Actions is free for public repositories. (Fly.io/Render free tiers are irrelevant here and were not relied on.)

### [x] T8.1 CI workflow
- **Files:** `.github/workflows/ci.yml`.
- **Behaviour:** on push/PR to `main`: job `lint` (Node 24: `npm ci`, `npm run lint`, `npm run typecheck`); job `test` matrix `{os: ubuntu-latest, node: [22, 24, 26]}` + `{os: windows-latest, node: 24}` running `npm ci` and `npm run coverage`; job `build` (`npm run build`, `npm pack --dry-run`, `node dist/cli.js --version`); job `dogfood`: `node src/cli.ts check --schema examples/demo/env.schema.json --env examples/demo/.env.ci`. Uses `actions/checkout@v4`… pinned majors, `permissions: contents: read`, `concurrency` cancel-in-progress.
- **Tests:** CI itself; plus a status badge in README.
- **Edge cases:** Windows line endings (`.gitattributes` with `* text=auto eol=lf` added here).
- **Acceptance:** push a branch → all jobs green in the Actions tab.
- **DoD:** CI green on `main`; badge renders.

> Note: Every job's commands ran on the developer's computer (Linux, Node 26). GitHub itself, Windows and Node 22 and 24 are UNVERIFIED until the first push; the badge shows nothing before that.
> Note: `dogfood` checks the demo with `--no-secrets`, because its tracked env files and its fake secret are findings on purpose. A second step scans all other tracked files.

### [x] T8.2 Release workflow (GitHub Release only)
- **Files:** `.github/workflows/release.yml`, `CHANGELOG.md`, `test/version.test.ts`.
- **Behaviour:** on tag `v*.*.*`: run `npm ci && npm run check && npm run build`, verify tag equals `package.json` version, `npm pack`, `gh release create "$TAG" envguard-*.tgz --generate-notes` with `permissions: contents: write`. **No `npm publish`.** Also move/create the floating major tag (`v0`) so `uses: nadarallen/envguard@v0` works.
- **Tests:** `test/version.test.ts`: `VERSION constant matches package.json version`.
- **Edge cases:** pre-release tags (`v0.1.0-rc.1`) create a prerelease (`--prerelease`).
- **Acceptance:** `git tag v0.1.0-rc.1 && git push --tags` → release with tarball appears; `npm i <tarball URL>` in a scratch project then `npx envguard --version`.
- **DoD:** release exists with tarball; install-from-URL works; README install section verified.
> Note: the workflow only runs on a pushed tag, so the release itself is UNVERIFIED. Locally: the check that the tag matches the version, `npm pack` and the version test. `private: true` stays in `package.json`: it blocks a publish to npm by accident.

---

## M9 — Demo and README screenshots (3 h)

### [ ] T9.1 Demo project and captured output
- **Files:** `examples/demo/{README.md,env.schema.ts,env.schema.json,.env,.env.example,src/env.ts}`, `docs/images/check-text.png`, `docs/images/github-annotations.png`, `docs/images/precommit-block.png`.
- **Behaviour:** demo with exactly: one missing var, one bad port, one bad enum, one extra var, one drift key, and one fake high-entropy value in `.env.example` (constructed safely, marked `# demo only`). Capture real terminal output (any free terminal screenshot tool, or `vhs`/`asciinema` if preferred) of `envguard check`; capture GitHub annotations from a real demo PR in this repository; capture the pre-commit hook blocking a commit.
- **Tests:** `test/examples/demo.test.ts`: `demo produces the documented findings` — run `main` on the demo; assert the exact set of codes `[EG001, EG002, EG003, EG003, EG010, EG023]`.
- **Edge cases:** the demo's fake secret must not trigger GitHub push protection (use a high-entropy random string, not a provider-shaped token).
- **Acceptance:** `npx vitest run test/examples`
- **DoD:** screenshots are of real runs (no mock-ups).
> Note: The demo gives `EG001, EG002, EG003, EG003, EG010, EG012, EG023`. EG012 comes with the extra variable: a key that is neither in the schema nor in the example breaks both rules.
> Note: `COOKIE_SALT` and `LOG_LEVEL` joined the schema for the high-entropy value and the drift key. The value has no provider's form, so neither gitleaks nor GitHub's push protection stops at it.
> Note: The demo showed that the CLI preferred `env.schema.json` when both schemas exist. It now follows the order of FR-05.
> Note: `check-text.png` and `precommit-block.png` are pictures of real runs. `github-annotations.png` needs a real pull request on GitHub, so it is missing and this box stays open.

### [x] T9.2 README update for v0.1.0
- **Files:** `README.md`, `CHANGELOG.md`.
- **Behaviour:** replace "planned" labels with real usage for shipped features; embed the screenshots; keep remaining stretch items marked planned; status line → `Status: v0.1.0 — MVP released`; CI badge; install-from-release instructions.
- **Tests:** none beyond `npm run check`; manual: every command in README run once and matches.
- **Acceptance:** `npm run check` and manual README walkthrough.
- **DoD:** README contains no claim about an unshipped feature without "planned".
> Note: The status line says `v0.1.0, not released yet`, because the release needs the owner's approval. Change it, and remove "planned" from the release, the Action and the pre-commit framework, in the release commit.

---

## Post-MVP (stretch, not estimated)
FR-S1 … FR-S9 in REQUIREMENTS.md. npm publishing (FR-S9) is a manual owner step: `npm login`, `npm publish --provenance --access public` from a clean checkout of a release tag — only after the owner approves it.

## Decisions needed (owner)
1. **Node floor 22.12 instead of 20** (Node 20 is EOL; Vitest 5 requires 22.12+). Alternative: keep Node 20 and pin Vitest 3.x.
2. **npm package name**: `envguard` was unclaimed on npm on 2026-12-15; claiming it requires publishing, which is not approved yet.
