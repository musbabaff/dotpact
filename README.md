<p align="center">
  <img src="./assets/banner.svg" alt="dotpact banner" width="100%" />
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dotpact"><img src="https://img.shields.io/npm/v/dotpact.svg" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/dotpact"><img src="https://img.shields.io/npm/dm/dotpact.svg" alt="npm downloads" /></a>
  <a href="https://github.com/musbabaff/dotpact/actions/workflows/ci.yml"><img src="https://github.com/musbabaff/dotpact/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg" alt="Node >= 20" />
  <img src="https://img.shields.io/badge/dependencies-0-success.svg" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/TypeScript-strict-3178c6.svg" alt="TypeScript Strict" />
</p>

**dotpact** is a zero-dependency `.env` and secret contract CLI + typed runtime validator that eliminates configuration drift across your codebase, `.env.example`, TypeScript `env.d.ts`, `docker-compose.yml`, `.github/workflows/*.yml`, and native Terraform/OpenTofu input declarations.

> **Try it live in your browser (paste `.env` → `env.d.ts` / `env.pact.json` / `.env.example`):** [musbabaff.github.io/dotpact](https://musbabaff.github.io/dotpact/)

Declare your environment variables **once** in `env.pact.json`, catch missing/undeclared/unused variables in CI, and never wake up to a production crash from a forgotten env var again.

---

## Why dotpact?

| Capability | `dotpact` | `dotenv` | Runtime-Only Schema (`zod`/`envalid`) |
| :--- | :---: | :---: | :---: |
| Typed runtime validation & coercion (10 built-in types) | Yes | No | Yes |
| Masks secret values automatically in error logs | Yes | No | Manual |
| Stage-aware requirements (`requiredIn: ["production"]`) | Yes | No | Manual |
| Codebase drift scanner (`process.env`, `import.meta.env`, Python `os.environ`) | **Yes** | No | No |
| Catches real secrets accidentally committed in `.env.example` | **Yes** | No | No |
| Cross-checks Compose, GitHub Actions & Terraform inputs | **Yes** | No | No |
| Auto-generates `.env.example`, `env.d.ts`, `ENV.md`, and optional `variables.tf` | **Yes** | No | No |
| Zero runtime dependencies | **Yes** | Yes | No |

---

## Quick Start

```bash
# 1. Reverse-engineer an existing repo into env.pact.json in 1 second
npx dotpact init

# 2. Validate .env + process.env for a target stage
npx dotpact check --stage production

# 3. Catch drift across src/, .env.example, docker-compose.yml & GitHub Actions in CI
npx dotpact drift

# 4. Regenerate .env.example, TypeScript env.d.ts, and ENV.md from your single contract
npx dotpact generate --example .env.example --types env.d.ts --docs ENV.md
```

---

## Example Contract (`env.pact.json`)

```json
{
  "schemaVersion": 1,
  "project": "acme-api",
  "variables": {
    "PORT": {
      "type": "port",
      "default": 3000,
      "group": "Server",
      "description": "HTTP listen port"
    },
    "DATABASE_URL": {
      "type": "url",
      "required": true,
      "secret": true,
      "group": "Database",
      "description": "Primary Postgres connection string"
    },
    "LOG_LEVEL": {
      "type": "enum",
      "values": ["debug", "info", "warn", "error"],
      "default": "info",
      "group": "Server"
    },
    "SENTRY_DSN": {
      "type": "url",
      "requiredIn": ["production"],
      "secret": true,
      "group": "Observability"
    }
  }
}
```

---

## Terraform / OpenTofu inputs

Terraform and OpenTofu read module input variables from environment variables named `TF_VAR_<name>`.
Use matching, case-sensitive keys in the contract. For example:

```json
{
  "schemaVersion": 1,
  "variables": {
    "TF_VAR_region": { "type": "string", "default": "eu-west-1" },
    "TF_VAR_replicas": { "type": "integer", "default": 2 },
    "TF_VAR_api_token": { "type": "string", "required": true, "secret": true }
  }
}
```

From that module's directory, run:

```bash
npx dotpact generate --tf variables.tf
npx dotpact drift
```

The regular `generate` outputs are unchanged. The optional `--tf` output includes
only `TF_VAR_*` entries, strips the prefix without changing the case, and maps
numeric/port types to `number`, booleans to `bool`, and other types (including
JSON-encoded strings) to `string`. Secret declarations are marked `sensitive`
and never embed a secret default or example. Optional inputs without a safe
default get `null`; inputs required in any stage are required in Terraform,
which has no matching stage concept. dotpact's additional validation constraints
are not translated into HCL validation expressions.

When there are native `.tf` files in the selected directory, `drift` compares
their top-level variable declarations (including those with defaults) against
the matching contract keys, reporting missing and stale entries. This is a
name-only check for the selected module; it does not evaluate HCL, traverse
child modules/cache directories, inspect `.tfvars` values, or validate
provider configurations. Use `--dir path/to/module` to check another module and
`--ignore-unused` to skip stale contract entries.

## Programmatic Runtime Loader

```ts
import { loadEnv } from "dotpact";
import contract from "./env.pact.json" with { type: "json" };
import type { TypedEnv } from "./env.d.ts";

// Fails fast on boot with ALL missing/invalid vars at once (secrets masked as [REDACTED])
export const env = loadEnv<TypedEnv>(contract, {
  stage: process.env.NODE_ENV,
});

console.log(env.PORT); // number (3000)
```

---

## Architecture

```mermaid
flowchart LR
    Contract["env.pact.json (Single Source of Truth)"] --> Check["dotpact check / loadEnv()"]
    Contract --> Gen["dotpact generate"]
    Gen --> Example[".env.example (No Real Secrets)"]
    Gen --> DTS["env.d.ts (NodeJS.ProcessEnv + TypedEnv)"]
    Gen --> Docs["ENV.md (Docs Table)"]
    Contract --> Drift["dotpact drift (CI Gate)"]
    Drift --> Code["src/ + docker-compose + GitHub Actions + Terraform inputs"]
```

---

## Contributing

Help expand Terraform/OpenTofu support, add Kubernetes ConfigMap/Secret manifests, Helm values drift checks, and YAML contract support! See [CONTRIBUTING.md](./CONTRIBUTING.md) and [`good first issue`](https://github.com/musbabaff/dotpact/labels/good%20first%20issue).

## License

MIT © [musbabaff](https://github.com/musbabaff)
