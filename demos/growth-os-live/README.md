# Growth OS live multi-engine integration runner

This runner boots three real Archway engines against real Docker containers and PostgreSQL 18 databases with zero simulated product servers:

1. [**Archway Commerce**](https://github.com/Archway-AI/archway-commerce) (`v0.1.0-beta.13`, prebuilt multi-arch GHCR images pulled anonymously with zero local Docker builds, PostgreSQL 18)
2. [**Archway Connections**](https://github.com/Archway-AI/archway-connections) (`main`, PostgreSQL 18 forced RLS, HTTP API as `connections_runtime`, Delivery Worker as `connections_worker`)
3. [**Archway Action Ledger**](https://github.com/Archway-AI/archway-action-ledger) (`main`, PostgreSQL 18 append-only `al_receipts`, `@archwayai/action-ledger-server` as `al_app`)

If you want a 2-second offline simulation with zero Docker, network, or workspace install requirements, use the sibling [local reference simulation](../growth-os-order-flow/README.md) (`demos/growth-os-order-flow/demo.mjs`).

## Prerequisites

- Docker with Docker Compose v2 (`docker compose`)
- Node.js 24+
- pnpm 10+
- git
- Internet access for shallow-cloning the three public repositories and anonymously pulling prebuilt GHCR images (zero API tokens or registry credentials required)

## Run from a fresh clone

```bash
git clone https://github.com/Archway-AI/.github.git archway-growth-os-live
node archway-growth-os-live/demos/growth-os-live/run.mjs
```

Write the redacted JSON proof receipt to disk or stream JSON to stdout:

```bash
node archway-growth-os-live/demos/growth-os-live/run.mjs --out ./growth-os-live-receipt.json
node archway-growth-os-live/demos/growth-os-live/run.mjs --json
```

The runner automatically creates a temporary scratch directory, clones shallow checkouts of `archway-commerce` (`v0.1.0-beta.13`), `archway-connections` (`main`), and `archway-action-ledger` (`main`), allocates collision-free loopback ports, executes all four stages, and tears down every child process, Docker Compose stack, volume, and temporary clone in `finally`.

### Options

| Flag | Default | Purpose |
|---|---|---|
| `--json` | `false` | Print redacted JSON receipt summary to stdout. |
| `--out <path>` | none | Write redacted JSON receipt summary to `<path>` (`0600` permissions). |
| `--commerce-ref <ref>` | `v0.1.0-beta.13` | Release tag for `archway-commerce` (matched to its prebuilt GHCR image). |
| `--commerce-image-tag <tag>` | derived from `--commerce-ref` | Explicit GHCR image tag when pairing `--prebuilt` with a branch or commit SHA. |
| `--connections-ref <ref>` | `main` | Tag, branch, or 40-char commit SHA for `archway-connections`. |
| `--action-ledger-ref <ref>` | `main` | Tag, branch, or 40-char commit SHA for `archway-action-ledger`. |
| `--commerce-dir <path>` | temp clone | Reuse an existing local `archway-commerce` checkout (never deleted; preserves `.env`). |
| `--connections-dir <path>` | temp clone | Reuse an existing local `archway-connections` checkout (never deleted). |
| `--action-ledger-dir <path>` | temp clone | Reuse an existing local `archway-action-ledger` checkout (never deleted). |
| `--work-dir <path>` | OS temp dir | Parent directory where this run creates a uniquely owned scratch folder. |
| `--keep-workdir` | `false` | Preserve this run's temporary scratch folder after teardown for debugging. |

## What the four live stages prove

1. **Stage 1 (Live Archway Commerce `v0.1.0-beta.13`).** Boots `./scripts/quickstart.sh --prebuilt` with an empty anonymous `DOCKER_CONFIG`, verifies `/ready`, `/`, `/admin/v1/me`, and PostgreSQL 18. Completes a hosted checkout for Order `#1001` (`WELCOME10` + `DEMO-GIFT-CARD-2026`) and verifies via Admin GraphQL that Order `#1001` is `PAID` (`CA$27.50` / `2750` minor CAD) and the gift card balance drops from `CA$100.00` (`10000` minor) to `CA$72.50` (`7250` minor).
2. **Stage 2 (Live Archway Connections).** Initializes PostgreSQL 18 with forced RLS across 82 tables and least-privilege `connections_runtime` and `connections_worker` roles. Ingests an `archway.event.v1` `order.completed` event for Order `#1001` with `consent.scope="marketing"` and `gpc: true`. Verifies that GPC caps effective scope to `analytics`, strips `fbclid` and `gclid`, preserves `ga`, delivers Destination A with a valid HMAC-SHA256 `x-archway-signature` (HTTP `200`, ISO-8601 `delivered_at` in PostgreSQL 18), and blocks Destination B (`blocked_consent`, `0` HTTP deliveries).
3. **Stage 3 (Live Archway Action Ledger).** Initializes PostgreSQL 18 with least-privilege `al_app` (`SELECT` and `INSERT` only on append-only `al_receipts`; `UPDATE` and `DELETE` revoked). Configures `commerce.order.refund` with a `2000` minor-unit auto cap. Verifies fail-closed `pending_approval` (`202`) on the `2750` minor refund, local RFC 8785 `payloadSha256` match, anti-self-approval rejection (`403 agent_not_allowed`), tampered-digest rejection (`409 payload_digest_mismatch`), separate-principal Better Auth operator approval (`200`), offline `war_v1` signature verification, pre-flight lease (`200`), and concurrent replay rejection (`409 warrant_already_executing`).
4. **Stage 4 (Governed refund, replay rejection, and offline 7-link receipt verification).** Executes Commerce Admin GraphQL `refundCreate` with `@idempotent(key: ...)`, verifies Order `#1001` transitions `PAID` to `REFUNDED`, and verifies the gift card balance restores `CA$100.00` -> `CA$72.50` -> `CA$100.00` (`10000 -> 7250 -> 10000` minor CAD). Atomically consumes the `war_v1` warrant (`200`), proves immediate replay rejection (`409 warrant_already_consumed` on both `/complete` and `/warrants/verify`), records outcome metrics (`200`), and verifies all 7 gapless receipt links offline via `@archwayai/action-ledger-core` `verifyReceiptChain` (`action.approved` at `seq 4`, `action.warrant_issued` at `seq 5`).

## Approval boundary qualification and redaction

- **Automated separate-principal approval (not live human browser review).** Stage 3 authenticates as a distinct Better Auth operator principal (`operator@archway.test`) separate from the agent API key to prove the cryptographic and role boundary programmatically (`approvalMode: "separate-principal-automated-operator"`, `liveHumanReviewPerformed: false`). It does not simulate or claim an interactive live human clicking inside a browser UI.
- **Fail-closed secret redaction.** Before emitting `--json` or writing `--out`, the runner redacts all registered runtime secrets, owner keys (`cmk_*`), Action Ledger keys (`al_dev_*`, `al_live_*`), Connections write keys (`wk_*`), raw `war_v1` warrants, Better Auth session cookies, PostgreSQL connection credentials, and cart or checkout query keys (`key`, `token`, `confirm_token`), then runs a leak self-check that aborts output if any secret pattern remains.

## Run the offline unit tests

CI and local contributors can validate CLI parsing, ref validation, redaction, `Date` ISO-8601 serialization, and receipt sequence resolution without Docker:

```bash
node --test demos/growth-os-live/run.test.mjs
```
