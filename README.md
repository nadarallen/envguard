# envguard

[![CI](https://github.com/nadarallen/envguard/actions/workflows/ci.yml/badge.svg)](https://github.com/nadarallen/envguard/actions/workflows/ci.yml)

> Validate `.env` files against a typed schema, catch drift and leaked secrets, and get typed accessors — with zero runtime dependencies.

**Status: architecture/planning — implementation in progress**

Nothing below is released yet. Usage sections are marked **planned** and describe the target behaviour defined in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## The problem

Environment variables are the most common way to configure an application, and the least checked:

- A deploy fails at 3 a.m. because `DATABASE_URL` was missing or `PORT` was `"80a"`.
- `.env.example` slowly drifts from what the code actually reads, so new contributors copy a broken template.
- A real API key ends up in `.env.example` or a committed `.env`, and is now in git history forever.
- Every project re-writes the same `process.env.X ?? throw` boilerplate with no types.

Existing tools each solve one slice (see [prior art](#prior-art)). envguard puts all of them behind **one schema** that is used by the CLI in CI and by the library at runtime.

## Who it's for

- Node.js / TypeScript developers who keep config in `.env` files.
- Teams that want a CI gate (GitHub Action or pre-commit hook) on configuration, not just code.
- Anyone who wants typed `env.PORT: number` instead of `process.env.PORT: string | undefined`.

## Planned features (MVP)

| Area | What it does |
|---|---|
| Schema | Define variables once in `env.schema.ts` (type-safe builders) or `env.schema.json`. |
| Validation | Missing and extra variables, empty values, duplicate keys, wrong types and formats: `string`, `int`, `number`, `boolean`, `url`, `port`, `email`, `enum`, `json`, regex patterns, min/max. |
| Drift | Compares schema ↔ `.env.example` ↔ `.env` (or the real `process.env` in CI) and reports keys missing from any side. |
| Secrets | Flags likely real secrets by known key prefixes (AWS, GitHub, Stripe, Slack, Google, OpenAI, Anthropic, private keys…) and by Shannon entropy; warns when a `.env` file is tracked by git. Values are always redacted in output. |
| Typed access | `createEnv(schema)` returns a fully typed, validated, frozen object. `envguard generate` writes a self-contained typed `env.ts` for JSON-schema users. |
| CI | A GitHub Action that annotates the exact file and line, plus a git pre-commit hook (`envguard hook install` or the `pre-commit` framework). |
| Output | Human text, JSON, and GitHub annotation formats; stable rule codes (`EG001`…); exit codes `0/1/2`. |

Stretch goals (variable expansion, monorepo mode, `.d.ts` output, SARIF, editor JSON Schema, more secret providers) are listed in [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md).

## Planned usage

### Schema (planned)

```ts
// env.schema.ts
import { defineSchema, e } from "envguard";

export default defineSchema({
  NODE_ENV: e.enum(["development", "test", "production"]).default("development"),
  PORT: e.port().default(3000),
  DATABASE_URL: e.url({ protocols: ["postgres", "postgresql"] }).secret(),
  STRIPE_SECRET_KEY: e.string().secret().optional(),
  FEATURE_FLAGS: e.json().optional(),
});
```

Or the equivalent JSON (planned):

```json
{
  "vars": {
    "PORT": { "type": "port", "default": 3000 },
    "DATABASE_URL": { "type": "url", "protocols": ["postgres", "postgresql"], "secret": true }
  }
}
```

### CLI (planned)

```sh
envguard check                      # validate .env against the schema, plus drift and secret checks
envguard check --from-process       # validate the real process environment (CI / container)
envguard check --format github      # GitHub annotations
envguard scan --staged              # secret scan of staged files (used by the pre-commit hook)
envguard generate --out src/env.ts  # write a typed accessor
envguard init                       # draft a schema from an existing .env.example
envguard hook install               # install the git pre-commit hook
```

### Library (planned)

```ts
import { createEnv } from "envguard";
import schema from "./env.schema.ts";

export const env = createEnv(schema); // throws one readable error listing every problem
env.PORT;          // number
env.DATABASE_URL;  // string
```

### GitHub Action (planned)

```yaml
- uses: nadarallen/envguard@v0
  with:
    schema: env.schema.ts
    example: .env.example
```

## Installation (planned)

The first releases are published as **GitHub Releases** with an `npm pack` tarball attached. npm registry publishing is a later, manual step.

```sh
npm install --save-dev https://github.com/nadarallen/envguard/releases/download/v0.1.0/envguard-0.1.0.tgz
```

Requires Node.js 22.12 or newer. `.ts` schema files load natively on Node 22.18+; on older 22.x use `env.schema.mjs` or `env.schema.json`.

## Prior art

| Tool | What it does | How envguard differs |
|---|---|---|
| [dotenv-linter](https://github.com/dotenv-linter/dotenv-linter) (Rust) | Lints `.env` syntax and style (duplicates, ordering, quoting). | No types, no schema, no secret detection, no runtime accessors. |
| [envalid](https://github.com/af/envalid), [@t3-oss/env-core](https://github.com/t3-oss/t3-env) | Validate `process.env` at runtime with types. | Runtime only: no CLI/CI gate, no `.env.example` drift, no secret hygiene; t3-env needs a validator library such as Zod. |
| [dotenv-safe](https://github.com/rolodato/dotenv-safe) | Fails if keys in `.env.example` are missing. | Presence only — no types, formats, extras or secrets. |
| gitleaks / detect-secrets | General-purpose secret scanners. | Not schema-aware; envguard focuses on env files and knows which keys are meant to be secret. |

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Requirements](docs/REQUIREMENTS.md)
- [Implementation plan](docs/plans/IMPLEMENTATION_PLAN.md)
- [Decision records](docs/decisions/)

## License

[MIT](LICENSE) © Allen Nadar
