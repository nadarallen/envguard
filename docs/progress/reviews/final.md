# Final review before v0.1.0, third look (HEAD d0606ee)

Verdict: PASS

N1, 6 and 8 are closed; only nits remain. CI, the Action, the release workflow and the annotations picture have not run on GitHub.

Verified on Linux, Node 26.15.0, in copies of d0606ee: `npm run check` 31 files and 435 tests passed; coverage 91.6 % lines, 85.28 % branches; build and the CI dogfood scan passed.

## Closed in d0606ee

| # | Evidence |
|---|---|
| N1 values in braces | JSX attribute, YAML `{{ }}`, `API_KEY={...}` and object literals are reported; `scan --staged` exits 1; one finding per token |
| 6 end of a pasted key | 360 generated keys (RSA 1024 and 2048, also CRLF; P-256, P-384, Ed25519), unquoted in `.env`: no line echoed. Empty variables stay accepted |
| 8 `init --force` | Warns that `env.schema.ts` still wins, for `.mts` and `.json`; no warning when nothing wins |

No regression found in the diff from 167b651: no double finding, no new false positive on 2 533 real files (compared with 90eee5a: one added, none lost), 1 MB lines scanned in under 1.5 s.

## Nits (no change needed for the release)

- `.pre-commit-hooks.yaml`: with `entry: envguard scan --`, a user's `args: [--format, github]` are read as file names (exit 2). README documents no args.
- Go `var apiKey string = "..."` and `[]string{"..."}` are still not reported; neither was before.
- Alphabet constants under names with `KEY` give EG021 (a warning, exit 0).
- `init --out x.ts` in a CommonJS project writes an unloadable file (the load error says what to do).

## Earlier findings

- First review, 1 to 12: closed (checked at 167b651; 6 and 8 completed in d0606ee). FR-07 wording for `on`/`off` is left to the owner.
- Second look: the BOM and `createEnv` wording nits are fixed too.
- Milestone reviews M0 to M7: closed; `_` before a known token still matches, which detects more, not less.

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
| FR-11 | met | `src/secrets/scan.ts`, `patterns.ts`, `entropy.ts` | `secrets/*.test.ts` |
| FR-12 | met; a tracked file is an error, the text says warn | `src/secrets/git.ts` | `secrets/git.test.ts` |
| FR-13 | met | `src/cli/commands/scan.ts` | `cli/scan.test.ts` |
| FR-14 | met | `src/runtime/create-env.ts` | `runtime/create-env*.test.ts` |
| FR-15 | met | `src/generate/accessor.ts` | `generate/accessor.test.ts`, `cli/generate.test.ts` |
| FR-16 | met | `src/init/infer.ts` | `init/infer.test.ts`, `cli/init.test.ts` |
| FR-17 | met | `src/report/*.ts` | `report/reporters.test.ts` |
| FR-18 | met | `src/cli/main.ts`, commands | `cli/*.test.ts` |
| FR-19 | met, not run on GitHub | `action.yml` | `action.test.ts` |
| FR-20 | met | `commands/hook.ts`, `.pre-commit-hooks.yaml` | `cli/hook.test.ts` |
| NFR-01 | met | `package.json` | `smoke.test.ts` |
| NFR-02 | met in config; only Node 26 run | `package.json`, `ci.yml` | none locally |
| NFR-03 | met | `tsconfig*.json` | `npm run typecheck`; installed types checked |
| NFR-04 | met | `vitest.config.ts` | `npm run coverage` |
| NFR-05 | met | `src/report/redact.ts` | `report/reporters.test.ts` |
| NFR-06 | met (1 000 lines, 0.1 s); no test of `check` itself | `src/parse/dotenv.ts` | `parse/dotenv.test.ts` (parser timing) |
| NFR-07 | met in `src/` (no network import) | `src/` | none |
| NFR-08 | met | workflows, `package.json` | none |
| NFR-09 | met in config; Windows not run | `.gitattributes`, `ci.yml` | `parse/dotenv.test.ts` |

## Not verified

- Anything on GitHub, Windows, Node 22 and 24, and installation through the pre-commit framework.
- What happens if a user approves the blocked `prepare` script.
