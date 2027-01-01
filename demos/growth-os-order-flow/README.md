# One order through the Growth OS

This walkthrough sends one order through four Archway engines using Node 24 built-in modules and zero external dependencies.

## Run in self-contained mode

Self-contained mode starts four local loopback HTTP servers on ephemeral ports and finishes in under two seconds. It requires no Docker containers, databases, or API keys.

```bash
git clone https://github.com/Archway-AI/.github.git
node .github/demos/growth-os-order-flow/demo.mjs
```

Add `--json` to inspect every HTTP payload, consent routing decision, warrant claim, and SHA-256 receipt record.

```bash
node .github/demos/growth-os-order-flow/demo.mjs --self-contained --json
```

Self-contained mode runs local loopback reference servers that implement the same HTTP wire contracts as the full Docker stacks. It does not start PostgreSQL, Temporal, or the Rust workers.

## Run against live Docker stacks

When all four engines are running locally on their default non-colliding ports, switch to `--live`.

```bash
COMMERCE_URL=http://127.0.0.1:4318 \
CONNECTIONS_URL=http://127.0.0.1:8787 \
FLOWS_URL=http://127.0.0.1:4101 \
LEDGER_URL=http://127.0.0.1:4100 \
node demos/growth-os-order-flow/demo.mjs --live
```

Live mode probes `/ready` (or `/health`) on Commerce, `/healthz` on Connections, `/readyz` on Flows, and `/health` on Action Ledger before sending any mutation. If any endpoint fails its probe, the command exits with status `1` instead of falling back to local reference servers.

## What each stage verifies

1. **Archway Commerce.** Creates a cart using integer minor units (`7900` cents subtotal minus a `7900` cent gift card equals `0` cents due), confirms the hosted order, and reads the order back through Admin GraphQL at `/admin/api/2026-10/graphql.json`.
2. **Archway Connections.** Ingests the order as an `archway.event.v1` event with `analytics` consent and Global Privacy Control enabled. The router strips marketing click IDs (`fbclid`, `gclid`), delivers the event to `warehouse_clickhouse`, and withholds delivery to `meta_capi` with reason `missing_marketing_consent`.
3. **Archway Flows.** Starts a durable refund guardrail workflow. Because the `7900` cent refund exceeds the `5000` cent auto-refund limit, the workflow pauses in `awaiting_human_approval` instead of executing a side effect.
4. **Archway Action Ledger.** Records `action.proposed` with an RFC 8785 canonical SHA-256 payload digest, records human approval, and mints a single-use `war_v1` HMAC-SHA256 warrant. Flows consumes the warrant once to finish the run. A simulated replay of the same warrant fails with HTTP `409` (`warrant_already_consumed`). The script then verifies the four-entry SHA-256 receipt chain offline with zero network calls.

## Run the test suite

```bash
node --test demos/growth-os-order-flow/demo.test.mjs
```

The test suite verifies the four-stage pipeline, consent withholding, single-use warrant replay rejection, offline receipt tamper detection (mutating a body byte, mutating a hash byte, or dropping a middle entry), and fail-closed live health probes.
