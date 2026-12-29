# Final review before v0.1.0 (M0 to M9, HEAD 90eee5a)

Verdict: PASS WITH FIXES

No blocker. Three major and nine minor findings. CI, the Action, the release workflow and the annotations picture have not run on GitHub.

Verified on Linux, Node 26.15.0, in copies: `npm run check` 30 files and 388 tests passed (also on a fresh clone with no `dist/`); coverage 90.75 % lines, 83.73 % branches; build, pack and offline install passed.

## Major

**1. `init` writes a schema that cannot be loaded in a CommonJS project** (`src/cli/commands/init.ts:46`)
- Input: `npm init -y` with npm 12 (writes `"type": "commonjs"`), install the packed file, `envguard init`, `envguard check`.
- Happens: `Failed to load schema: Cannot use import statement outside a module`, exit 2. `generate` fails the same way. These are the README's first commands.
- Should: the drafted schema loads.
- Fix: when the nearest `package.json` says `commonjs`, default to `env.schema.mts` (tried by hand: `check` passes).
- Failing test (`test/examples/demo.test.ts`, next to the `init` case): in a temp folder with `{"type":"commonjs"}`, `init` then `check` must not exit 2. The present test runs with no `package.json`, so it passes anyway.

**2. `scan` misses a known token in ordinary code declarations** (`src/secrets/scan.ts:272`)
- Input: a fake GitHub token in `const token = "..."`, `export const API_KEY = "..."`, `const apiKey: string = "..."`, `API_KEY := "..."`, a Dockerfile `ENV API_KEY=...`, or a YAML list item `- API_KEY=...`.
- Happens: `No problems found`, exit 0, for each. `scan --staged`, and so the hook, lets `.ts` files with it be committed. A key that contains a space is dropped.
- Should: these are assignments with secret-looking names (architecture section 5) and are reported. README shows `envguard scan .env.example config.ts`.
- Fix: run the known patterns over every generic line, as is already done for private keys, and note it in section 5. Or take the last word of the left side as the key, handling type annotations.
- Failing test (`test/secrets/scan.test.ts`): each line above, built at run time, gives EG020.

**3. A secret in a variable not marked `secret` is printed in full** (`src/validate/formats.ts:22`, `src/generate/accessor.ts:209`)
- Input: an enum variable holding a fake AWS key id, or a port variable holding a fake GitHub token; `check`, `check --from-process --format github`, `createEnv`.
- Happens: EG003 ends with `(got <the whole token>)`, also in the same report that flags it with EG020. In CI it lands in the log and the annotation.
- Should: NFR-05, and architecture section 7: values are never echoed for any EG02x finding.
- Fix: in `fail`, leave the value out when `matchKnownPattern(raw)` or `isHighEntropy(raw)` is true; do the same in the generated `_preview` caller.
- Failing test (`test/report/reporters.test.ts`): a non-secret `port` holding a fake token; no format may contain it. The present leak test only uses a `secret` variable.

## Minor

**4. Many parse errors crash `check`** (`src/validate/validate.ts:48`). 200 000 lines `x` give `internal error: Maximum call stack size exceeded`, exit 2. Fix: push in a loop.

**5. A tracked `.env` in a subfolder is not scanned for values** (`src/cli/commands/check.ts:133`). Run in `sub/` with a tracked `sub/.env` holding a fake token: EG022 but no EG020, since git returns paths from the top and `envRel` is from the folder. Fix: treat any non-empty `trackedFiles([envRel])` as tracked.

**6. Parse findings can show value text** (`src/parse/dotenv.ts:196`, key names in EG002 and EG012). A pasted connection string with `?a=1` and no `KEY=` prints its first 32 characters, password included. An unquoted multi-line key block prints the line ending in `=` as a variable name, in full. Fix: omit the preview when the text has `://` or looks random; redact random-looking key names.

**7. `--quiet` can say there is nothing wrong and then fail** (`src/cli/commands/check.ts:159`). `--quiet --max-warnings 0` with one warning prints `No problems found`, exit 1. Fix: keep the warning count in the summary.

**8. Writes that surprise** (`src/cli/commands/init.ts:52`, `generate.ts:48`)
- `generate --out env.schema.json` replaces the schema with code, without a word.
- `init` follows a dangling `env.schema.ts` link and creates the file outside the project.
- `init` beside an `env.schema.json` writes a `.ts` draft that `check` then prefers, so the real schema is silently ignored.
- Fix: refuse to overwrite a file without the generated header; use `fileKind` in `init`; refuse when any schema name exists.

**9. Booleans also accept `on` and `off`** (`src/validate/formats.ts:70`). The plan asks for it; README and FR-07 do not list it. Fix: add both to README (FR-07 needs the owner's approval).

**10. The Action changes the job's Node version** (`action.yml:35`). `setup-node` in a composite action stays for later steps; README does not say. Fix: one README line.

**11. npm 12 warns on every install** (`package.json:28`). Installing the packed file reports a blocked install script, `prepare: npm run build`, although `dist/` is shipped. `package.json:21` also ships `action.yml`, whose `src/cli.ts` is not in the package. Fix: explain the warning in README; drop `action.yml` from `files`.

**12. Small leftovers.** The framework hook fails on a file named `-n.txt` (`unknown option`; open M7 nit). One 65 KB value of dots in an `email` variable takes 11.6 s (`src/validate/formats.ts:9`).

## Earlier reviews

| Review | State in the code |
|---|---|
| M5 majors: C1 characters, `Math.max` stack, empty `--staged` JSON | Closed (`sanitize.ts`, `text.ts`, `scan.ts`); the same kind of stack fault remains in finding 4 |
| M7 1 and 2: type change, submodule | Closed, tried in a temp repository |
| M7 3: staged file over 10 MiB | Closed, 11 MB file skipped with a notice |
| M7 4 and 5: git failure in the Action, input wiring | Closed; swapping `--strict` and `--from-process` now fails a test |
| M7 6 and 7: framework hook, shared hooks folder | Closed (documented; note shown) |
| M7 nits | `-` file names still open; the rest documented |
| M0-M1 lone CR; M2 majors; M3 majors; M4 majors | Closed (M3 empty default by changing the contract) |
| M4 minor: pattern boundaries | Partly: `_` before a token still matches; detects more, not less |
| 239054f (TypeScript draft) | Fixed for ES module projects; see finding 1 |
| e8c64d8 (discovery order) | Consistent in CLI, library and Action |

## Requirements

| ID | State | File | Test (under `test/`) |
|---|---|---|---|
| FR-01 | met | `src/parse/dotenv.ts` | `parse/dotenv.test.ts` |
| FR-02 | met | `src/parse/dotenv.ts` | `parse/dotenv-errors.test.ts` |
| FR-03 | met | `src/schema/builders.ts` | `schema/builders.test.ts` |
| FR-04 | met | `src/schema/json.ts` | `schema/json.test.ts` |
| FR-05 | met | `src/schema/load.ts`, `src/cli/commands/shared.ts` | `schema/load.test.ts`, `cli/check.test.ts` |
| FR-06 | met | `src/validate/validate.ts` | `validate/validate.test.ts` |
| FR-07 | met (also `on`/`off`) | `src/validate/formats.ts` | `validate/formats.test.ts` |
| FR-08 | met | `validate.ts`, `dotenv.ts` | `validate/validate.test.ts` |
| FR-09 | met | `src/drift/drift.ts` | `drift/drift.test.ts` |
| FR-10 | met | `src/cli/commands/check.ts` | `cli/check.test.ts` |
| FR-11 | partly (2) | `src/secrets/scan.ts`, `patterns.ts`, `entropy.ts` | `secrets/*.test.ts` |
| FR-12 | partly (5); tracked file is an error, the text says warn | `src/secrets/git.ts` | `secrets/git.test.ts` |
| FR-13 | partly (2) | `src/cli/commands/scan.ts` | `cli/scan.test.ts` |
| FR-14 | met | `src/runtime/create-env.ts` | `runtime/create-env*.test.ts` |
| FR-15 | met | `src/generate/accessor.ts` | `generate/accessor.test.ts`, `cli/generate.test.ts` |
| FR-16 | partly (1) | `src/init/infer.ts` | `init/infer.test.ts`, `cli/init.test.ts` |
| FR-17 | met | `src/report/*.ts` | `report/reporters.test.ts` |
| FR-18 | met | `src/cli/main.ts`, commands | `cli/*.test.ts` |
| FR-19 | met, not run on GitHub | `action.yml` | `action.test.ts` |
| FR-20 | met | `commands/hook.ts`, `.pre-commit-hooks.yaml` | `cli/hook.test.ts` |
| NFR-01 | met | `package.json` | `smoke.test.ts` |
| NFR-02 | met in config; only Node 26 run | `package.json`, `ci.yml` | none locally |
| NFR-03 | met | `tsconfig*.json` | `npm run typecheck`; installed types checked |
| NFR-04 | met | `vitest.config.ts` | `npm run coverage` |
| NFR-05 | partly (3, 6) | `src/report/redact.ts` | `report/reporters.test.ts` |
| NFR-06 | met (1 000 lines, 0.1 s); no test of `check` itself | `src/parse/dotenv.ts` | `parse/dotenv.test.ts` (parser timing) |
| NFR-07 | met in `src/` (no network import) | `src/` | none |
| NFR-08 | met | workflows, `package.json` | none |
| NFR-09 | met in config; Windows not run | `.gitattributes`, `ci.yml` | `parse/dotenv.test.ts` |

## Other checks

- Ran: `init` (ts, json), `check`, `generate`, `--check`, `hook install`, blocked commit, `uninstall`, `createEnv`, `check --from-process`, README clone steps and the demo.
- `--help` matches the program and README, apart from findings 7 and 9.
- Packed file: every runtime and type file is there; the extra is `action.yml` (finding 11).
- Workflows: no failure found by reading; rights are `contents: read`, with write only in the release job.
- Pictures: the text report matches real output; neither picture shows private data. No personal path in tracked files.

## Not verified

- Anything on GitHub, Windows, Node 22 and 24, and installation through the pre-commit framework.
- What happens if a user approves the blocked `prepare` script (finding 11).
- Whether `npx --no-install` contacts the registry when the local install is missing (seen in M7, not repeated).
