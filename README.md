# Archway-AI `.github`

Organization-wide GitHub community health files (`profile/README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `.github/ISSUE_TEMPLATE/`, `.github/PULL_REQUEST_TEMPLATE.md`), the single-source `catalog.json`, Growth OS demos (`demos/growth-os-order-flow/` offline simulation and `demos/growth-os-live/` live multi-engine Docker + PostgreSQL 18 runner), and **thin, SHA-pinned composite setup actions** shared across `Archway-AI/*` repositories.

## Explicit Non-Goal: No Monolithic `universal-ci.yml`

This repository intentionally does **not** host a centralized `universal-ci.yml` or org-wide CI orchestrator. Every Archway repository owns its own triggers, job DAGs, branch-protection required check contexts, PostgreSQL/Temporal/ClickHouse service containers, and sharding topology.

Shared composite actions under `actions/` are extracted **only** for repetitive setup and hygiene primitives proven identical across 3 or more repositories.

## SHA-Pinning & Supply-Chain Policy

1. **Zero unpinned third-party tags:** Every external `uses: owner/repo@<sha>` reference in this repository (both `actions/*/action.yml` and `.github/workflows/*.yml`) MUST pin a full 40-character commit SHA with an inline version comment (e.g. `# v4.4.0`).
2. **Consumer pinning:** Downstream repositories SHOULD pin references to `Archway-AI/.github/actions/<name>@<40-char-sha>` so upstream updates roll out intentionally via PR.
3. **No direct expression interpolation in shell steps:** Composite actions prohibit all `${{ ... }}` expression interpolation inside `run:` scripts and pass dynamic values strictly through `env:` variables.
4. **Least-privilege checkouts:** Workflows using `actions/checkout` declare `permissions: contents: read` and `persist-credentials: false`.

## Composite Actions

### `actions/setup-node-pnpm`

Installs `pnpm` and Node.js with lockfile-aware pnpm store caching and an optional `pnpm install --frozen-lockfile`.

| Input | Default | Description |
|---|---:|---|
| `node-version` | `'24'` | Node.js version to install (`24`, `26`, or exact semver). |
| `pnpm-version` | `''` | Optional pnpm version; leave empty to honor `packageManager` in `package.json`. |
| `install` | `'true'` | Run `pnpm install --frozen-lockfile` (`'true'` or `'false'`). |
| `cache` | `'true'` | Enable `actions/setup-node` pnpm store cache (`'true'` or `'false'`); set `'false'` on lockfile-free checkouts. |
| `working-directory` | `'.'` | Directory in which to run `pnpm install --frozen-lockfile`. |
| `cache-dependency-path` | `''` | Optional lockfile path forwarded to `actions/setup-node`. |

### `actions/setup-rust`

Installs a Rust toolchain (`dtolnay/rust-toolchain`) and optionally configures `Swatinem/rust-cache`.

| Input | Default | Description |
|---|---:|---|
| `toolchain` | `'stable'` | Rust toolchain spec (`stable`, `1.100.1`, `nightly`). |
| `components` | `''` | Comma-separated rustup components (e.g. `'rustfmt, clippy'`). |
| `targets` | `''` | Comma-separated targets (e.g. `'wasm32-unknown-unknown'`). |
| `cache` | `'true'` | Enable `Swatinem/rust-cache` (`'true'` or `'false'`). |
| `workspaces` | `''` | Optional newline-separated Cargo workspace paths. |
| `shared-key` | `''` | Optional shared cache key passed to `Swatinem/rust-cache`. |
| `cache-key` | `''` | Optional additional cache key suffix (`key`). |
| `cache-targets` | `'true'` | Cache Cargo workspace target directories (`'true'` or `'false'`). |
| `cache-on-failure` | `'false'` | Save cache on job failure (`'true'` or `'false'`). |

### `actions/setup-python-uv`

Installs Python (`actions/setup-python`) and `uv` (`astral-sh/setup-uv`) with lockfile-aware caching and optional `uv sync`.

| Input | Default | Description |
|---|---:|---|
| `python-version` | `'3.11.13'` | Python version to install. |
| `uv-version` | `''` | Optional pinned `uv` version (e.g. `'0.8.11'`). |
| `enable-cache` | `'true'` | `astral-sh/setup-uv` cache mode (`'true'`, `'false'`, or `'auto'`). |
| `cache-dependency-glob` | `'**/uv.lock'` | Lockfile glob controlling the `uv` cache key. |
| `working-directory` | `'.'` | Working directory for `setup-uv` and optional `uv sync`. |
| `sync` | `'false'` | Run `uv sync` after setup (`'true'` or `'false'`). |
| `sync-frozen` | `'true'` | Pass `--frozen` to `uv sync`. |
| `sync-all-extras` | `'false'` | Pass `--all-extras` to `uv sync`. |
| `sync-extra` | `''` | Comma-separated extra names (validated against `^[A-Za-z0-9._-]+$`). |
| `sync-no-editable` | `'false'` | Pass `--no-editable` to `uv sync`. |

### `actions/ci-policy-check`

Fail-closed workflow hygiene, SHA-pinning, composite-action safety, and PR DCO verifier (requires PyYAML for duplicate-key-safe parsing; auto-bootstraps pinned `PyYAML==6.0.2` into `$RUNNER_TEMP` if absent).

| Input | Default | Description |
|---|---:|---|
| `check-workflows` | `'true'` | Enforce job `timeout-minutes`, PR `concurrency`, and explicit `permissions`. |
| `check-actions` | `'false'` | Recursively validate `actions/**/action.{yml,yaml}` and all referenced local `./` composite manifests for metadata, explicit `shell:`, SHA pins, and zero `${{ ... }}` expression interpolation inside `run:`. |
| `workflows-dir` | `'.github/workflows'` | Workflows directory to scan. |
| `actions-dir` | `'actions'` | Composite actions directory to scan. |
| `max-timeout-minutes` | `'60'` | Upper bound on job `timeout-minutes`. |
| `require-sha-pins` | `'false'` | Fail if any external `uses:` is not pinned to a full 40-hex commit SHA (or `@sha256:` for `docker://`). |
| `require-persist-credentials-false` | `'false'` | Require `persist-credentials: false` on `actions/checkout` steps. |
| `check-dco` | `'false'` | Verify `Signed-off-by` trailers across `dco-base-sha..dco-head-sha` (requires full history / `fetch-depth: 0`). |
| `dco-base-sha` | `''` | Full 40-hex base commit SHA for DCO checks. |
| `dco-head-sha` | `''` | Full 40-hex head commit SHA for DCO checks. |

## Verification

On every pull request, `.github/workflows/validate-actions.yml` runs:

1. Pinned `actionlint` (`1.7.12`, SHA-256 verified)
2. `./actions/ci-policy-check` with `require-sha-pins: 'true'`, `check-actions: 'true'`, and `require-persist-credentials-false: 'true'`
3. `python3 -B -m unittest discover -s actions/ci-policy-check -p 'test_*.py' -v`
4. `node scripts/verify-profile.mjs`, `scripts/verify-profile.test.mjs`, `scripts/check-catalog-drift.test.mjs`, `demos/growth-os-order-flow/demo.test.mjs`, `demos/growth-os-live/run.test.mjs`, and `demos/growth-os-order-flow/demo.mjs`
5. Live runner smoke checks for `setup-node-pnpm`, `setup-python-uv`, and `setup-rust`

Weekly and on manual `workflow_dispatch`, `.github/workflows/check-catalog-drift.yml` runs a read-only audit (`node scripts/check-catalog-drift.mjs`) comparing `catalog.json` against live `registry.npmjs.org` and GitHub Releases without mutating repository files.
