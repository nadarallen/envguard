# Changelog

## 0.1.0 (not released yet)

The first version.

- **Schema** in TypeScript or JSON with nine types, limits, patterns, defaults and secret variables.
- **`envguard check`** validates a `.env` file or the process environment, compares it with `.env.example`, and finds secrets and tracked `.env` files.
- **`envguard scan`** finds secrets in any files or in what is staged for commit.
- **`envguard generate`** writes a typed accessor without dependencies; `--check` tells CI when it is stale.
- **`envguard init`** drafts a schema from an existing `.env.example`.
- **`envguard hook`** installs a git pre-commit hook. The pre-commit framework is supported as well.
- **`createEnv`** gives a typed, validated and frozen object at runtime.
- **GitHub Action** that marks the exact file and line.
- Reports as text, JSON and GitHub annotations, with stable rule codes and exit codes.

### Known limits

- `scan <files>` and the hook of the pre-commit framework look for secret values only. `scan --staged` also reports a staged `.env` file as such.
- No variable expansion (`${OTHER}`) in `.env` files.
- Secret detection uses known key formats and randomness. It can miss a secret and it can report a harmless value.
- `.ts` schemas need Node.js 22.18 or newer. On 22.12 to 22.17 use a `.json` or `.mjs` schema.
- Not on the npm registry. Install the file attached to the release.
