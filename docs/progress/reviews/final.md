# Final review before v0.1.0, second look (HEAD 167b651)

Verdict: PASS WITH FIXES

One major regression from the fix commit and three minor leftovers. CI, the Action, the release workflow and the annotations picture have not run on GitHub.

Verified on Linux, Node 26.15.0, in copies of 167b651: `npm run check` 31 files and 427 tests passed; coverage 91.5 % lines, 85.13 % branches; build, pack (74 files) and offline install passed; the CI dogfood commands and the demo staleness check passed.

## New finding

**N1 (major). Values in braces are no longer scanned** (`src/secrets/scan.ts:285`)
- Input: a fake GitHub token in a JSX line `apiKey={"..."}` (own line), a YAML template `token: {{ "..." }}`, or `API_KEY={...}`.
- Happens: `No problems found`; `scan --staged` exits 0, so the hook lets it in. 90eee5a reported all three.
- Should: reported, as before.
- Cause: any right side starting with `{` is parsed as an object; when it holds no names, the line yields nothing.
- Fix: `const inner = parseGenericAssignments(trimmed.slice(i)); if (inner.length > 0) return inner;` and fall through otherwise. Tried in a copy: the three lines are reported again, object literals still work, 80 secret tests pass.
- Failing test (`test/secrets/final-review.test.ts`): each line above, built at run time, gives EG020.

## Remaining minor

**6. The end of a pasted private key can still be printed** (`src/parse/dotenv.ts:196`). 30 generated 2048-bit RSA keys, unquoted in `.env`, `check --format json`: in 22 the last base64 line (20 to 28 characters) appears as a variable name. It is too short to look random. Full 64-character lines and pasted URLs are now hidden. Fix: an unquoted entry whose value is only `=` and whose name has lower case letters is an EG006 that does not show the name.

**8. `init --force` can write a draft that `check` ignores** (`src/cli/commands/init.ts:79`). CommonJS project with an unloadable `env.schema.ts`: `init --force` writes `env.schema.mts`, `check` still loads the `.ts` and fails. The same with `--format json` beside a `.ts`. Fix: with `--force`, say which earlier-named schema still takes precedence.

## Nits (no change needed for the release)

- `.pre-commit-hooks.yaml`: with `entry: envguard scan --`, a user's `args: [--format, github]` are read as file names (exit 2). README documents no args.
- Go `var apiKey string = "..."` and `[]string{"..."}` are still not reported; neither was before.
- Alphabet constants under names with `KEY` now give EG021 (a warning, exit 0). On 2 968 real files the new parser added one finding and lost none.
- Architecture section 7 says values are never echoed in `createEnv` errors; a harmless wrong value is shown there.
- `init --out x.ts` in a CommonJS project writes an unloadable file (the load error now says what to do).
- A generated file saved with a BOM is taken for a foreign one.

## Findings of the first review

| # | State at 167b651 | Evidence from the real program |
|---|---|---|
| 1 CommonJS draft | Closed | `npm init -y`, `init` writes `.mts`, `check` exit 0 |
| 2 code declarations | Closed | all six forms reported, hook blocks; but see N1 |
| 3 token in messages | Closed | `check` (text, json, github), generated accessor, `createEnv`: no token |
| 4 many parse errors | Closed | 200 000 errors reported |
| 5 subfolder `.env` | Closed | EG020 and EG022 |
| 6 value text in parse findings | Partly | URL hidden; key ends remain, above |
| 7 `--quiet` | Closed | `0 errors, 1 warning`, exit 1 |
| 8 surprising writes | Closed without `--force` | `generate` refuses the schema, `init` refuses a second schema and a dangling link |
| 9 `on`/`off` | README lists them | FR-07 wording left for the owner |
| 10 Node version | Closed | README says it |
| 11 npm 12 warning | Closed | README explains; `action.yml` no longer packed |
| 12 `-n.txt`, email time | Closed | 0.08 s; 300 000 random strings match the old expression |

README and architecture sections 5 and 7 match the behaviour apart from N1 and the `createEnv` nit. No realistic variable name was hidden or rejected by the new secret-like check. Earlier milestone reviews: unchanged, all closed.

## Requirements

| ID | State | File | Test (under `test/`) |
|---|---|---|---|
| FR-01 | met | `src/parse/dotenv.ts` | `parse/dotenv.test.ts` |
| FR-02 | met | `src/parse/dotenv.ts` | `parse/dotenv-errors.test.ts` |
| FR-03 | met | `src/schema/builders.ts` | `schema/builders.test.ts` |
| FR-04 | met | `src/schema/json.ts` | `schema/json.test.ts` |
| FR-05 | met | `src/schema/load.ts`, `src/cli/commands/shared.ts` | `schema/load.test.ts`, `cli/check.test.ts` |
| FR-06 | met | `src/validate/validate.ts` | `validate/validate.test.ts` |
| FR-07 | met (also `on`/`off`, owner to confirm the wording) | `src/validate/formats.ts` | `validate/formats.test.ts` |
| FR-08 | met | `validate.ts`, `dotenv.ts` | `validate/validate.test.ts` |
| FR-09 | met | `src/drift/drift.ts` | `drift/drift.test.ts` |
| FR-10 | met | `src/cli/commands/check.ts` | `cli/check.test.ts` |
| FR-11 | partly (N1) | `src/secrets/scan.ts`, `patterns.ts`, `entropy.ts` | `secrets/*.test.ts` |
| FR-12 | met; a tracked file is an error, the text says warn | `src/secrets/git.ts` | `secrets/git.test.ts` |
| FR-13 | partly (N1) | `src/cli/commands/scan.ts` | `cli/scan.test.ts` |
| FR-14 | met | `src/runtime/create-env.ts` | `runtime/create-env*.test.ts` |
| FR-15 | met | `src/generate/accessor.ts` | `generate/accessor.test.ts`, `cli/generate.test.ts` |
| FR-16 | met (see 8) | `src/init/infer.ts` | `init/infer.test.ts`, `cli/init.test.ts` |
| FR-17 | met | `src/report/*.ts` | `report/reporters.test.ts` |
| FR-18 | met | `src/cli/main.ts`, commands | `cli/*.test.ts` |
| FR-19 | met, not run on GitHub | `action.yml` | `action.test.ts` |
| FR-20 | met | `commands/hook.ts`, `.pre-commit-hooks.yaml` | `cli/hook.test.ts` |
| NFR-01 | met | `package.json` | `smoke.test.ts` |
| NFR-02 | met in config; only Node 26 run | `package.json`, `ci.yml` | none locally |
| NFR-03 | met | `tsconfig*.json` | `npm run typecheck`; installed types checked |
| NFR-04 | met | `vitest.config.ts` | `npm run coverage` |
| NFR-05 | met, small residue (6) | `src/report/redact.ts` | `report/reporters.test.ts` |
| NFR-06 | met (1 000 lines, 0.1 s); no test of `check` itself | `src/parse/dotenv.ts` | `parse/dotenv.test.ts` (parser timing) |
| NFR-07 | met in `src/` (no network import) | `src/` | none |
| NFR-08 | met | workflows, `package.json` | none |
| NFR-09 | met in config; Windows not run | `.gitattributes`, `ci.yml` | `parse/dotenv.test.ts` |

## Not verified

- Anything on GitHub, Windows, Node 22 and 24, and installation through the pre-commit framework.
- What happens if a user approves the blocked `prepare` script.
