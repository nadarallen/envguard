# envguard

> **Where the code is:** this page describes the newest version, on the [`t3/envguard-m0-m3`](https://github.com/nadarallen/envguard/tree/t3/envguard-m0-m3) branch. The `main` branch still has an earlier version, so check out that branch to run what you see here.

[![CI](https://github.com/nadarallen/envguard/actions/workflows/ci.yml/badge.svg)](https://github.com/nadarallen/envguard/actions/workflows/ci.yml)

**Find broken configuration and leaked secrets in `.env` files before they reach production.**

You describe your environment variables once. envguard then checks your `.env` file, keeps `.env.example` up to date, stops secrets from being committed, and gives your code typed values. It has no runtime dependencies and never uses the network.

![The output of envguard check: four errors and three warnings, each with its line, rule code, variable and reason](docs/images/check-text.png)

Three commands to start, once envguard is [installed](#installation):

```sh
npx envguard init           # draft a schema from your .env.example
npx envguard check          # find what is wrong
npx envguard hook install   # scan every commit for secrets
```

Status: v0.1.0, not released yet

## Contents

[What it does](#what-it-does) · [How it works](#how-it-works) · [Installation](#installation) · [Schema](#schema) · [Commands](#commands) · [Library](#library) · [Pre-commit hook](#pre-commit-hook) · [GitHub Action](#github-action) · [Exit codes](#exit-codes) · [Rules](#rules) · [Security](#security) · [Limits](#limits) · [Development](#development)

## What it does

| Problem | What envguard does |
|---|---|
| A deployment fails because `DATABASE_URL` is missing or `PORT` is `80a` | Checks every variable for presence, type, format and limits |
| `.env.example` no longer matches the code | Compares the schema, `.env.example` and `.env` with each other |
| A real key ends up in git | Finds known key formats and random-looking values, in files or in what is staged for commit |
| `process.env.PORT` is `string \| undefined` everywhere | Gives you a typed, validated, frozen object |

It is for Node.js and TypeScript projects that keep their configuration in `.env` files or in the environment of a CI job or container.

To see it work, open the [demo project](https://github.com/nadarallen/envguard/blob/t3/envguard-m0-m3/examples/demo/README.md). Its configuration is broken on purpose.

## How it works

You write one schema: the list of variables your program needs, with their types. Every command compares something with that list.

```mermaid
flowchart LR
    Schema["Schema<br/>env.schema.ts or .json"] --> Check["Checks:<br/>types, drift"]
    Env[".env or the real<br/>environment"] --> Check
    Example[".env.example"] --> Check
    Files["Files or<br/>staged changes"] --> Scan["Secret scan"]
    Env -->|"file tracked by git"| Scan
    Example --> Scan
    Check --> Problems["List of problems"]
    Scan --> Problems
    Problems --> Report["Report: text,<br/>JSON or GitHub"]
    Report --> Exit["Exit code 0, 1 or 2"]
    Schema --> Typed["Typed values<br/>for your code"]
```

What happens when you run `envguard check`:

1. **Load the schema.** envguard finds `env.schema.*` in the folder and checks that the schema itself is valid.
2. **Read the files.** `.env` and `.env.example` are split into names and values, and each one keeps its line number.
3. **Check every value.** Is it there? Does it have the right type, format and size? `PORT=80a` fails here.
4. **Compare the three lists.** A variable that is in the schema but not in `.env.example`, or the other way round, is reported. So is a variable in `.env` that `.env.example` lacks.
5. **Look for secrets.** `.env.example` is searched, and `.env` too if git tracks it. Values are compared with known key formats, such as AWS or GitHub keys. Long values that look random are reported too.
6. **Report.** Each problem is printed with its file, line and rule code, and the exit code tells CI whether to stop. A value that looks secret, or is marked secret, is never repeated in a message.

The same parts are used in four places: on your computer (`check`), at every commit (the hook runs `scan --staged`), in a pull request (the GitHub Action) and when your program starts (`createEnv`).

| Part | What it does | Code |
|---|---|---|
| Parser | Reads `.env` text and keeps line numbers | `src/parse/` |
| Schema | The `e.*` builders, the JSON format, loading and checking | `src/schema/` |
| Validation | Turns text into typed values and applies the limits | `src/validate/` |
| Drift | Compares schema, example and `.env` | `src/drift/` |
| Secret scan | Known formats, randomness, git files | `src/secrets/` |
| Reports | Text, JSON and GitHub output | `src/report/` |
| Generator and runtime | Typed `env.ts` and `createEnv` | `src/generate/`, `src/runtime/` |
| Commands | `check`, `scan`, `generate`, `init`, `hook` | `src/cli/` |

Parsing, validation, drift and secret matching never touch files, git or the screen, so they can be tested with plain text. More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Installation

You need Node.js 22.12 or newer. Schemas in TypeScript need 22.18 or newer.

**Today, from a clone.** Build the package:

```sh
git clone https://github.com/nadarallen/envguard.git
cd envguard
npm ci --ignore-scripts
npm run build
npm pack
```

Then install the file in your own project:

```sh
npm install --save-dev /path/to/envguard/envguard-0.1.0.tgz
```

**After the release (planned).** The same file will be attached to the GitHub release:

```sh
npm install --save-dev https://github.com/nadarallen/envguard/releases/download/v0.1.0/envguard-0.1.0.tgz
```

If you use `createEnv` in production code, install it with `--save` instead of `--save-dev`. envguard is not on the npm registry.

npm 12 warns that it blocked the `prepare` script of envguard. You can ignore that: the script only builds `dist/`, and the package already contains it.

## Schema

`envguard init` writes a first draft from your `.env.example`. You can also write the schema yourself:

```ts
// env.schema.ts
import { defineSchema, e } from "envguard";

export default defineSchema({
  NODE_ENV: e.enum(["development", "test", "production"]).default("development"),
  PORT: e.port().default(3000).description("HTTP port"),
  DATABASE_URL: e.url({ protocols: ["postgres", "postgresql"] }).secret(),
  SESSION_SECRET: e.string().min(16).secret(),
  SUPPORT_EMAIL: e.email().optional(),
});
```

The same in JSON, for projects without TypeScript:

```json
{
  "vars": {
    "NODE_ENV": { "type": "enum", "values": ["development", "test", "production"], "default": "development" },
    "PORT": { "type": "port", "default": 3000, "description": "HTTP port" },
    "DATABASE_URL": { "type": "url", "protocols": ["postgres", "postgresql"], "secret": true },
    "SESSION_SECRET": { "type": "string", "min": 16, "secret": true },
    "SUPPORT_EMAIL": { "type": "email", "optional": true }
  }
}
```

| Type | Accepts |
|---|---|
| `string` | Any text |
| `int`, `number` | Whole numbers; decimal numbers, also `1e3` |
| `boolean` | `true`, `false`, `1`, `0`, `yes`, `no`, `on`, `off` in any case |
| `port` | 1 to 65535 |
| `url` | An absolute URL, with `protocols` only those |
| `email` | An email address |
| `enum` | One of the listed words |
| `json` | Valid JSON |

Add `optional`, `default`, `secret`, `description`, `pattern`, `min` and `max` as needed. `min` and `max` limit the value of a number and the length of a text. A variable is required unless it is optional or has a default. The value of a `secret` variable is never printed.

Without `--schema`, envguard takes the first of these files in the current folder: `env.schema.ts`, `.mts`, `.mjs`, `.js`, `.json`.

## Commands

`envguard <command> --help` lists the options with examples.

### `envguard check`

Validates `.env` against the schema, compares it with `.env.example`, and looks for secrets.

```sh
envguard check
envguard check --env .env.staging --strict
envguard check --from-process --format json
```

| Option | Meaning |
|---|---|
| `--schema <path>` | Schema file. Default: found by itself |
| `--env <path>` | File to validate. Default: `.env` |
| `--example <path>` | Example file. Default: `.env.example` |
| `--from-process` | Validate the real environment instead of a file, for CI and containers |
| `--strict` | A variable that is not in the schema is an error, not a warning |
| `--no-drift`, `--no-secrets` | Skip the comparison or the secret scan |
| `--format text\|json\|github` | Report for people, programs or GitHub annotations |
| `--max-warnings <n>` | Fail when there are more warnings than this |
| `--quiet` | Hide notices and warnings in the text report |

### `envguard scan`

Looks for secrets only, and needs no schema.

```sh
envguard scan .env.example config.ts
envguard scan --staged
```

If a finding is a false alarm, end the line with the comment `# envguard-allow`.

### `envguard generate`

Writes a typed accessor that works without envguard at runtime. `--check` fails when the file is out of date, which is useful in CI.

```sh
envguard generate --out src/env.ts
envguard generate --out src/env.ts --check
```

Your code then uses `import { env } from "./env.ts"`. A file that envguard did not write is never replaced.

### `envguard init`

Drafts a schema from `.env.example`. It guesses the types and marks names that look secret. It stops if the folder already has a schema, unless you add `--force` or `--out`. In a project with `"type": "commonjs"` in `package.json` the draft is `env.schema.mts`, because Node.js would not load it as `.ts`.

```sh
envguard init
envguard init --format json --out env.schema.json
```

## Library

`createEnv` validates the environment when your program starts:

```ts
import { createEnv } from "envguard";
import schema from "./env.schema.ts";

export const env = createEnv(schema);

env.PORT; // number
env.SUPPORT_EMAIL; // string | undefined
```

If anything is wrong, it throws one `EnvValidationError` that lists every problem. It reads `process.env`. To check something else, pass `createEnv(schema, { source: myValues })`. It does not load `.env` files. Node.js does that with `node --env-file=.env app.ts`.

## Pre-commit hook

`envguard hook install` scans the staged files before every commit and stops the commit if it finds a secret or a `.env` file:

![A commit stopped by the hook, because .env.example holds a value that looks like a secret](docs/images/precommit-block.png)

- envguard must be installed in the project, because the hook runs that copy.
- A hook that envguard did not write is left alone unless you add `--force`.
- `envguard hook uninstall` removes it.

For the [pre-commit framework](https://pre-commit.com), after the release (planned):

```yaml
repos:
  - repo: https://github.com/nadarallen/envguard
    rev: v0.1.0
    hooks:
      - id: envguard-scan
```

## GitHub Action

The Action marks each problem at its line in the pull request. It becomes available with the release (planned).

```yaml
jobs:
  env:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: nadarallen/envguard@v0
        with:
          from-process: "true"
        env:
          DATABASE_URL: ${{ secrets.DATABASE_URL }}
          SESSION_SECRET: ${{ secrets.SESSION_SECRET }}
```

| Input | Default | Meaning |
|---|---|---|
| `schema` | found by itself | Schema file |
| `env-file` | `.env` | File to validate |
| `example` | `.env.example` | Example file |
| `from-process` | `false` | Validate the variables of the job instead of a file |
| `strict` | `false` | Variables outside the schema are errors |
| `scan` | `true` | Also scan every tracked `.env*` file for secrets |
| `working-directory` | `.` | Folder to run in |

A `.env` file is normally not in git, so a job has none. Use `from-process`, or create the file in an earlier step.

The Action sets up Node.js 24, and later steps of the same job use that version too. If they need another one, run `actions/setup-node` after it.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | No errors. Warnings are allowed unless `--max-warnings` is exceeded |
| `1` | Errors found, too many warnings, or an out-of-date file with `generate --check` |
| `2` | Wrong usage, or a schema that is missing or invalid |

## Rules

| Code | Level | Meaning |
|---|---|---|
| EG001 | error | A required variable is missing |
| EG002 | warning, error with `--strict` | A variable is not in the schema |
| EG003 | error | A value has the wrong type or format |
| EG004 | error | A required variable is empty |
| EG005 | warning | A variable is defined twice |
| EG006 | error | A line cannot be read |
| EG010 | warning | A variable of the schema is missing from the example file |
| EG011 | warning | The example file has a variable that the schema does not know |
| EG012 | warning | `.env` has a variable that the example file does not mention |
| EG020 | error | A value has the format of a known key, for example from AWS, GitHub or Stripe |
| EG021 | warning | A value looks random, like a secret |
| EG022 | error | A `.env` file is tracked by git |
| EG023 | error | The example file holds a value that looks like a real secret |

## Security

- **Values stay private.** Secret variables and secret findings are never printed. Another wrong value is shown, up to 40 characters, unless it looks like a secret itself. That check can miss one, so mark sensitive variables as `secret`.
- **A TypeScript or JavaScript schema is code.** envguard runs it, as your project would. Do not run `check` on a schema you do not trust. JSON schemas are only read.
- **No network and no telemetry.** The only program that envguard itself starts is `git`.
- **A finding means the secret needs to be replaced.** Removing it from the file does not remove it from git history.

## Limits

- Secret detection uses known key formats and randomness. It can miss a secret, above all a short one, and it can report a harmless value. A random value of 32 letters and digits can already be below the limit.
- `${OTHER}` in a `.env` file is not expanded.
- Every tracked `.env*` file except example files gives EG022, also a harmless `.env.ci`.
- Only `envguard hook install` and `scan --staged` report a committed `.env` file as such. The hook of the pre-commit framework and `scan <files>` look for secret values only.
- The package is for ES modules only.

Planned for later: variable expansion, several environments and monorepos in one run, SARIF reports, a `--fix` option, an editor schema for `env.schema.json`, your own secret patterns, and the npm registry. The full list is in the [requirements](docs/REQUIREMENTS.md).

## Prior art

| Tool | What it does | How envguard differs |
|---|---|---|
| [dotenv-linter](https://github.com/dotenv-linter/dotenv-linter) (Rust) | Lints `.env` syntax and style (duplicates, ordering, quoting). | No types, no schema, no secret detection, no runtime accessors. |
| [envalid](https://github.com/af/envalid), [@t3-oss/env-core](https://github.com/t3-oss/t3-env) | Validate `process.env` at runtime with types. | Runtime only: no CLI/CI gate, no `.env.example` drift, no secret hygiene; t3-env needs a validator library such as Zod. |
| [dotenv-safe](https://github.com/rolodato/dotenv-safe) | Fails if keys in `.env.example` are missing. | Presence only — no types, formats, extras or secrets. |
| gitleaks / detect-secrets | General-purpose secret scanners. | Not schema-aware; envguard focuses on env files and knows which keys are meant to be secret. |

## Development

```sh
npm ci --ignore-scripts
npm run check      # lint, types and tests
npm run coverage   # tests with coverage, at least 85 % of the lines
npm run build      # writes dist/
node src/cli.ts check --help   # runs the CLI from source
```

CI is set up for Linux with Node.js 22, 24 and 26, and for Windows with Node.js 24.

- [Architecture](docs/ARCHITECTURE.md)
- [Requirements](docs/REQUIREMENTS.md)
- [Implementation plan](docs/plans/IMPLEMENTATION_PLAN.md)
- [Decision records](docs/decisions/)
- [Changelog](https://github.com/nadarallen/envguard/blob/t3/envguard-m0-m3/CHANGELOG.md)

## License

[MIT](LICENSE) © Allen Nadar
