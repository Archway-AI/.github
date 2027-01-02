# Growth OS order-flow local reference simulation

This script is a fast 2-second offline local reference simulation of the four-engine order, consent, approval, and receipt architecture. It uses Node 24 built-in modules on local loopback ephemeral ports with zero external dependencies, Docker containers, databases, or credentials.

## Scope

The script starts four local loopback HTTP reference servers to model how Commerce, Connections, Flows, and Action Ledger exchange data and enforce invariants. It does not start PostgreSQL, Temporal, or the Rust workers, and it does not speak every live product HTTP route from the Docker Compose stacks.

To run the real multi-engine stack against live Docker containers and PostgreSQL 18 across **Archway Commerce `v0.1.0-beta.13`**, **Archway Connections**, and **Archway Action Ledger**, use the sibling [Growth OS live multi-engine runner](../growth-os-live/README.md) (`demos/growth-os-live/run.mjs`).

## Run the local reference simulation

```bash
git clone https://github.com/Archway-AI/.github.git archway-reference-demo
node archway-reference-demo/demos/growth-os-order-flow/demo.mjs
```

Pass `--json` to print every simulated HTTP payload, consent routing decision, warrant claim, and SHA-256 receipt record. The legacy `--self-contained` flag stays accepted as a compatibility alias for this default simulation mode.

```bash
node archway-reference-demo/demos/growth-os-order-flow/demo.mjs --json
```

## Run a real live transaction with Archway Commerce

For a real end-to-end transaction against Docker and PostgreSQL 18, run either the [live multi-engine runner](../growth-os-live/README.md) (`node demos/growth-os-live/run.mjs`) or [Archway Commerce](https://github.com/Archway-AI/archway-commerce) (`v0.1.0-beta.13`) directly with its repeatable strict checkout and cleanup refund tour:

```bash
git clone --depth 1 --branch v0.1.0-beta.13 \
  https://github.com/Archway-AI/archway-commerce.git
cd archway-commerce
./scripts/quickstart.sh --prebuilt
printf 'Paste the local demo owner key printed above and press Enter\n'
IFS= read -rs ARCHWAY_OWNER_KEY </dev/tty
export ARCHWAY_OWNER_KEY
node examples/tour.ts --strict --refund
```

`./scripts/quickstart.sh --prebuilt` starts PostgreSQL 18, runs migrations and forced tenant RLS setup, seeds the store, and prints a local `cmk_...` demo owner key once to stdout. `node examples/tour.ts --strict --refund` runs a live gift-card-funded hosted checkout, confirms that Admin GraphQL returns the created order, and runs a cleanup refund to restore the demo state.

Zero-key alternative (skips `ARCHWAY_OWNER_KEY` and Admin GraphQL refund verification; creates a non-refunded demo order):

```bash
node examples/tour.ts
```

## What each simulated stage checks

1. **Archway Commerce reference stage.** Creates a cart using integer minor units (`7900` cents subtotal minus a `7900` cent gift card equals `0` cents due), confirms the simulated order, and reads the order back from a simulated `/admin/api/2026-10/graphql.json` endpoint.
2. **Archway Connections reference stage.** Ingests the order as an `archway.event.v1` event with `analytics` consent and Global Privacy Control enabled. The router strips marketing click IDs (`fbclid`, `gclid`), delivers the event to `warehouse_clickhouse`, and withholds delivery to `meta_capi` with reason `missing_marketing_consent`.
3. **Archway Flows reference stage.** Starts a simulated refund guardrail workflow. Because the `7900` cent refund exceeds the `5000` cent auto-refund threshold, the run pauses in `awaiting_human_approval` instead of executing a side effect.
4. **Archway Action Ledger reference stage.** Records `action.proposed` with an RFC 8785 canonical SHA-256 payload digest, records human approval, and mints a single-use `war_v1` HMAC-SHA256 warrant. The simulated Flows run consumes the warrant once to complete. Replaying the same warrant returns HTTP `409` (`warrant_already_consumed`). The script then checks the four-entry SHA-256 receipt chain offline with zero network calls.

## Run the test suite

```bash
node --test demos/growth-os-order-flow/demo.test.mjs
```

The test suite verifies the four-stage simulation, consent withholding, single-use warrant replay rejection, offline receipt tamper detection (mutating a body byte, mutating a hash byte, or dropping a middle entry), and CLI flag handling.
