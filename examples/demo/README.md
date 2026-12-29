# Demo: a small shop

A project whose configuration is broken on purpose. Every problem in it is one that envguard finds. All values are invented.

| File | What it is |
|---|---|
| `env.schema.ts` | The schema: which variables exist and what they may hold |
| `env.schema.json` | The same schema as JSON, for projects without TypeScript |
| `.env` | The broken configuration |
| `.env.example` | The template for new developers, with two mistakes in it |
| `.env.ci` | A valid configuration, used by this repository's CI |
| `src/env.ts` | The typed accessor that `envguard generate` wrote |

## Try it

Build envguard once in the repository's main folder (`npm ci --ignore-scripts && npm run build`), then work in a copy of the demo:

```sh
cp -r examples/demo /tmp/shop && cd /tmp/shop
alias envguard="node $OLDPWD/dist/cli.js"
```

**1. What is wrong?**

```sh
envguard check
```

Seven findings in one run, exit code 1:

| Where | Code | Problem |
|---|---|---|
| `.env`, line 2 | EG003 | `NODE_ENV` is `staging`, which is not one of the allowed words |
| `.env`, line 3 | EG003 | `PORT` is `80a`, not a port |
| `.env`, line 6 | EG002, EG012 | `DEBUG_TOOLBAR` is neither in the schema nor in the example |
| `.env` | EG001 | `DATABASE_URL` is missing |
| `.env.example` | EG010 | `LOG_LEVEL` is in the schema, but the template does not mention it |
| `.env.example`, line 6 | EG023 | `COOKIE_SALT` holds a value that looks like a real secret |

**2. The same check on a good configuration**

```sh
envguard check --env .env.ci --example .env.ci
```

No problems, exit code 0.

**3. A secret on its way into git**

```sh
envguard scan .env.example
```

It finds the value in line 6. `envguard hook install` runs such a scan before every commit and stops the commit if it finds something.

Inside this repository, `check` also reports EG022: the demo's `.env` files are committed, and outside a demo that is a mistake.
