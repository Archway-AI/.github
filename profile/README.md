# Archway

**Open-source, Apache-2.0, agent-first Growth OS.**

Archway provides modular engines for commerce, CRM, durable workflows, customer data, reviews, conversion, ELT, content, and human-in-the-loop agent governance. Adopt one component alongside your current stack, or self-host the complete platform with 0% revenue share.

---

## Flagship products

| | |
|---|---|
| [<img src="https://raw.githubusercontent.com/Archway-AI/archway-commerce/main/docs/assets/storefront-themes.png" alt="Archway Commerce starter storefront themes" width="420" />](https://github.com/Archway-AI/archway-commerce)<br />[**Archway Commerce**](https://github.com/Archway-AI/archway-commerce)<br />Self-hosted commerce engine with Shopify `2026-10` GraphQL compatibility, Rust and WASM functions, and 0% revenue share. | [<img src="https://raw.githubusercontent.com/Archway-AI/archway-flows/main/docs/assets/flows-studio.png" alt="Archway Flows Studio workflow canvas" width="420" />](https://github.com/Archway-AI/archway-flows)<br />[**Archway Flows**](https://github.com/Archway-AI/archway-flows)<br />Durable automation engine on Temporal, Rust, QuickJS-NG sandbox, Flows Studio, and Action Ledger approvals. |
| [<img src="https://raw.githubusercontent.com/Archway-AI/archway-crm/main/docs/assets/crm-deal-room-portal.png" alt="Archway CRM interactive buyer deal-room portal" width="420" />](https://github.com/Archway-AI/archway-crm)<br />[**Archway CRM**](https://github.com/Archway-AI/archway-crm)<br />B2B AI CRM on PostgreSQL 18 forced RLS, Rust and WASM query kernel, 94 MCP tools, and a [live deal-room portal demo](https://portals.crm.archwayai.com/q/demo). | [<img src="https://raw.githubusercontent.com/Archway-AI/archway-connections/main/docs/assets/connections-studio.png" alt="Archway Connections Operator Studio event inspector" width="420" />](https://github.com/Archway-AI/archway-connections)<br />[**Archway Connections**](https://github.com/Archway-AI/archway-connections)<br />Self-hosted event router and composable CDP with 26 first-party destinations, 6 polyglot SDKs, and deterministic replay. |
| [<img src="https://raw.githubusercontent.com/Archway-AI/archway-reviews/main/docs/assets/widgets-showcase.png" alt="Archway Reviews Shadow-DOM storefront widgets" width="420" />](https://github.com/Archway-AI/archway-reviews)<br />[**Archway Reviews**](https://github.com/Archway-AI/archway-reviews)<br />Product reviews, Q&A, verified-buyer proofs, and Shadow-DOM widgets under 25 KB with zero per-order fees. | [<img src="https://raw.githubusercontent.com/Archway-AI/archway-convert/main/docs/assets/convert-admin.png" alt="Archway Convert admin console with holdout-lift experiments" width="420" />](https://github.com/Archway-AI/archway-convert)<br />[**Archway Convert**](https://github.com/Archway-AI/archway-convert)<br />Storefront upsells and holdout-lift experiments on a Rust and WASM rules kernel and Shopify Functions under 256 KiB. |

---

## System architecture

Each layer runs standalone or connects through shared event contracts, PostgreSQL 18 tenant isolation, and signed Action Ledger warrants.

```mermaid
flowchart LR
  subgraph EDGE["Storefronts and apps"]
    SF["Storefronts (Astro, Hydrogen, Next.js)"]
    UI["archway-ui and archway-content"]
    PX["archway-pixel and @archwayai/cmp"]
  end

  subgraph PLANE["Event and data plane"]
    CONN["archway-connections (26 destinations, 6 SDKs)"]
    ELT["archway-data (Rust ELT, DuckDB DAGs)"]
  end

  subgraph ENGINES["Growth OS engines"]
    COM["archway-commerce (Shopify 2026-10 API)"]
    CRM["archway-crm (B2B CRM, Deal Rooms)"]
    REV["archway-reviews (Widgets under 25 KB)"]
    CONV["archway-convert (Experiments, Upsells)"]
    FLOW["archway-flows (Temporal, QuickJS-NG)"]
    KB["archway-kb (Knowledge Studio, MCP)"]
  end

  subgraph CORE["Shared core and governance"]
    PG[("PostgreSQL 18, FORCE RLS")]
    WASM["Rust and WASM kernels"]
    KIT["archway-growth-kit (host, pg-scope, config, app-cli)"]
    LEDGER["archway-action-ledger (Warrants, Receipts)"]
  end

  UI --> SF
  SF --> PX
  SF --> COM
  PX --> CONN
  CONN --> ELT
  CONN --> COM
  CONN --> CRM
  CONN --> FLOW
  COM --> REV
  COM --> CONV
  ELT --> KB
  COM --> PG
  CRM --> PG
  REV --> PG
  CONV --> PG
  FLOW --> PG
  KB --> PG
  COM --> WASM
  CRM --> WASM
  CONV --> WASM
  FLOW --> WASM
  KB --> WASM
  COM --> KIT
  REV --> KIT
  CONV --> KIT
  FLOW --> LEDGER
  CRM --> LEDGER
  KB --> LEDGER
```

---

## 60-second self-hosted quickstarts

Every engine runs locally with Docker Compose or a single native binary.

### Archway Commerce

Boot a seeded store from prebuilt multi-arch `linux/amd64` and `linux/arm64` GHCR images in about 38 s on Apple Silicon.

```bash
git clone https://github.com/Archway-AI/archway-commerce.git
cd archway-commerce
./scripts/quickstart.sh --prebuilt
```

### Archway Flows

Start Temporal, the Rust worker, the QuickJS-NG sandbox, PostgreSQL 18, and Flows Studio in one command.

```bash
git clone https://github.com/Archway-AI/archway-flows.git
cd archway-flows
./deploy/single-host/up.sh
```

### Archway CRM

Explore the [live buyer deal-room portal demo](https://portals.crm.archwayai.com/q/demo), or start a seeded self-hosted stack on PostgreSQL 18.

```bash
git clone https://github.com/Archway-AI/archway-crm.git
cd archway-crm
./deploy/single-host/up.sh --seed
```

### Archway Connections

Launch the event router, consent gate, delivery worker, and Operator Studio with 26 first-party destinations and 6 polyglot SDKs.

```bash
git clone https://github.com/Archway-AI/archway-connections.git
cd archway-connections
./scripts/quickstart.sh
```

### Archway Reviews and Archway Convert

Run Reviews for Shadow-DOM widgets under 25 KB with zero per-order fees, or run Convert for a Rust and WASM rules kernel, Shopify Functions under 256 KiB, and holdout-lift experiments.

```bash
# Archway Reviews
git clone https://github.com/Archway-AI/archway-reviews.git
cd archway-reviews
./scripts/quickstart.sh && docker compose up -d --build --wait

# Archway Convert
git clone https://github.com/Archway-AI/archway-convert.git
cd archway-convert
./scripts/quickstart.sh && docker compose up -d --build --wait
```

### Archway Data (`v0.2.1`)

Download a prebuilt single binary for Linux x64 or macOS arm64 from the [v0.2.1 release](https://github.com/Archway-AI/archway-data/releases/tag/v0.2.1). Manifest validation completes in about 12 ms, and the offline Shopify starter runs with no credentials.

```bash
# macOS arm64 archive shown. Linux x64 and arm64 archives are on the v0.2.1 release page.
curl -fsSLO https://github.com/Archway-AI/archway-data/releases/download/v0.2.1/archway-data-v0.2.1-aarch64-apple-darwin.tar.gz
tar -xzf archway-data-v0.2.1-aarch64-apple-darwin.tar.gz

git clone https://github.com/Archway-AI/archway-data.git
cd archway-data
../archway-data validate --manifest fixtures/shopify-starter-manifest.example.json
../archway-data test-connector --spec fixtures/sources/shopify.rest.json --fixtures fixtures/shopify
```

### GitHub-repo apps (`@archwayai/app-cli`)

Create and validate an `archway.app.v1` repository directly from npm.

```bash
npx @archwayai/app-cli init ./my-app --template function --slug my-vip-discount
npx @archwayai/app-cli validate ./my-app
```

---

## SDK and MCP quickstarts

### Hook-in agent governance and receipts

```bash
pnpm add @archwayai/action-ledger
```

```ts
import { createActionLedger } from '@archwayai/action-ledger';

const ledger = createActionLedger({
  url: process.env.ACTION_LEDGER_URL!,
  apiKey: process.env.ACTION_LEDGER_API_KEY!,
});

const result = await ledger.govern(
  {
    action: 'refund.create',
    target: 'order:123',
    subject: 'order:123',
    amountCents: 2500,
    currency: 'USD',
    input: { orderId: '123', amountCents: 2500, currency: 'USD' },
    risk: 'high',
  },
  async (warrant) => executeRefund('123', 2500, { idempotencyKey: warrant.actionId }),
  { waitForApprovalMs: 300_000 },
);
```

### Design system and human-in-the-loop UI

```bash
pnpm add @archwayai/ui
```

```tsx
import { DecisionCard, EvidenceThumb, ImpactPreview } from '@archwayai/ui/decision';
import '@archwayai/ui/styles.css';
```

### Git-native headless CMS, docs UI, and agent MCP server

```bash
pnpm add @archwayai/cms-core @archwayai/docs-ui @archwayai/mdx-blocks
```

Run the agent-first content CLI or MCP `stdio` server directly against any MDX content repository.

```bash
npx -y -p @archwayai/cms-mcp archway-cms --help
```

Configure the server in any MCP-compatible client. It is listed on the Official MCP Registry as `io.github.Archway-AI/cms-mcp`, runs read-only by default, and gates draft-only writes behind two-key confirmation.

```json
{
  "mcpServers": {
    "archway-cms": {
      "command": "npx",
      "args": ["-y", "-p", "@archwayai/cms-mcp", "archway-cms", "mcp", "--content-root", "/path/to/your-site/content"]
    }
  }
}
```

---

## Public open-source repositories

All 13 Archway Growth OS repositories below ship under Apache-2.0 with 0% revenue share. Server and multi-tenant repositories enforce PostgreSQL 18 forced row-level security (`FORCE ROW LEVEL SECURITY`) and use deterministic Rust and WASM modules where performance or replayability requires them.

| Repository | Focus |
|---|---|
| [`archway-commerce`](https://github.com/Archway-AI/archway-commerce) | Self-hosted commerce engine, hosted checkout, and merchant admin with Shopify `2026-10` API compatibility, Rust and WASM functions, GitHub-repo apps, and 0% revenue share. |
| [`archway-crm`](https://github.com/Archway-AI/archway-crm) | Agent-driven B2B CRM built on Rust and WASM, PostgreSQL 18 forced RLS, Next.js 16, Astro 5 deal-room portals, and 94 native MCP tools. |
| [`archway-flows`](https://github.com/Archway-AI/archway-flows) | Durable, governed automation engine on Temporal, Rust, QuickJS-NG sandbox, PostgreSQL 18 forced RLS, MCP, and Action Ledger. |
| [`archway-data`](https://github.com/Archway-AI/archway-data) | Single-binary Rust ELT engine, warm dlt worker pool, native REST, SQL, and CDC connectors, embedded DuckDB DAG executor, and MCP server. |
| [`archway-kb`](https://github.com/Archway-AI/archway-kb) | Governed knowledge engine (`archway.kb.v1`), Rust CLI, MCP, and HTTP server, PostgreSQL 18 forced RLS contract, and browser Knowledge Studio. |
| [`archway-connections`](https://github.com/Archway-AI/archway-connections) | Event router, consent gate, Reverse ETL, composable CDP core, 26 first-party destinations, 6 polyglot SDKs, Operator Studio, and MCP server. |
| [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Shared commerce app CLI, host adapters, durable workflows, PostgreSQL 18 RLS scoping (`@archwayai/pg-scope`), config-as-code, and mail suppressions. |
| [`archway-action-ledger`](https://github.com/Archway-AI/archway-action-ledger) | Approvals, spend caps, kill switches, single-use warrants, and offline-verifiable receipts for AI agents. |
| [`archway-ui`](https://github.com/Archway-AI/archway-ui) | React 19 design system, composable AppShell, CSP-safe persistence, and human-in-the-loop agent UI components. |
| [`archway-content`](https://github.com/Archway-AI/archway-content) | Git-native headless MDX content core, scoped docs, help, and blog UI, lossless MDX blocks, and MCP server. |
| [`archway-pixel`](https://github.com/Archway-AI/archway-pixel) | First-party browser analytics (`archway.event.v1`) and consent management (CMP) compatible with Shopify Customer Events and GA4. |
| [`archway-reviews`](https://github.com/Archway-AI/archway-reviews) | Self-hosted product reviews, Q&A, verified-buyer proofs, Shadow-DOM storefront widgets under 25 KB, PostgreSQL 18 forced RLS, and config-as-code with zero per-order fees. |
| [`archway-convert`](https://github.com/Archway-AI/archway-convert) | Self-hosted storefront experimentation, upsells, and holdout-lift attribution with a Rust and WASM rules kernel, Shopify Functions under 256 KiB, PostgreSQL 18 forced RLS, and config-as-code. |

Archway also publishes [`context-relay`](https://github.com/Archway-AI/context-relay) under the MIT license, an evidence-preserving context compression CLI for agent workflows.

---

## Live public packages (`@archwayai/*` on npm)

Every public Archway package is published under the `@archwayai` scope on `registry.npmjs.org` under Apache-2.0, with zero private registry tokens required.

| Package | Version | Repository | What it does |
|---|---|---|---|
| [`@archwayai/action-ledger`](https://www.npmjs.com/package/@archwayai/action-ledger) | `0.2.1` | [`archway-action-ledger`](https://github.com/Archway-AI/archway-action-ledger) | 5-line hook-in governance SDK (`ledger.govern`), Vercel AI SDK `governedTool`, stateless MCP server (listed on the Official MCP Registry as `io.github.Archway-AI/action-ledger`), and `action-ledger` CLI for human-approved agent actions and offline-verifiable receipts. |
| [`@archwayai/action-ledger-core`](https://www.npmjs.com/package/@archwayai/action-ledger-core) | `0.2.1` | [`archway-action-ledger`](https://github.com/Archway-AI/archway-action-ledger) | Pure TypeScript RFC 8785 canonical digests, policy floors, signed single-use execution warrants, and offline-verifiable hash-chained receipts. |
| [`@archwayai/action-ledger-server`](https://www.npmjs.com/package/@archwayai/action-ledger-server) | `0.2.1` | [`archway-action-ledger`](https://github.com/Archway-AI/archway-action-ledger) | Hono HTTP governance server, Better Auth org/agent identity, Postgres RLS + append-only receipt ledger, and Slack Model D approval courier. |
| [`@archwayai/ui`](https://www.npmjs.com/package/@archwayai/ui) | `0.15.1` | [`archway-ui`](https://github.com/Archway-AI/archway-ui) | Design tokens, composable Radix/React 19 AppShell, CSP-hashed pre-paint persistence, and agent-first HITL primitives (`DecisionCard`, `ImpactPreview`, fail-closed `EvidenceThumb`, `ExecutiveAwarenessList`). |
| [`@archwayai/cms-core`](https://www.npmjs.com/package/@archwayai/cms-core) | `1.1.1` | [`archway-content`](https://github.com/Archway-AI/archway-content) | Design-free Git-native MDX content engine: pluggable content types, Velite schema builder, lint & publish gates, GEO/AEO extractors, `/llms.txt` builders, static search, and optional runtime Blob projection. |
| [`@archwayai/docs-ui`](https://www.npmjs.com/package/@archwayai/docs-ui) | `1.3.0` | [`archway-content`](https://github.com/Archway-AI/archway-content) | Scoped React 19 / Next 16 UI system for docs, help centers, changelogs, and blogs with 8 built-in WCAG-verified themes, `defineDsTheme()`, and `DsDataTable`. |
| [`@archwayai/mdx-blocks`](https://www.npmjs.com/package/@archwayai/mdx-blocks) | `1.0.1` | [`archway-content`](https://github.com/Archway-AI/archway-content) | Lossless, UI-free MDX ↔ structured block (`VBlock[]`) bridge with byte-exact `rawMdx` preservation and `validateMdx()`. |
| [`@archwayai/cms-mcp`](https://www.npmjs.com/package/@archwayai/cms-mcp) | `1.0.1` | [`archway-content`](https://github.com/Archway-AI/archway-content) | Zero-dependency MCP JSON-RPC 2.0 `stdio` server (`archway-cms-mcp`, listed on the Official MCP Registry as `io.github.Archway-AI/cms-mcp`) and CLI (`archway-cms`) with 9 read-only tools, 2 resources, and 2 draft-only write tools gated behind two-key Decision Cards. |
| [`@archwayai/pixel`](https://www.npmjs.com/package/@archwayai/pixel) | `3.1.1` | [`archway-pixel`](https://github.com/Archway-AI/archway-pixel) | First-party browser analytics (`archway.event.v1`) with Shopify Customer Events, Hydrogen, React, 2-way GA4/GTM, opt-in plugin bus (`/plugins`), and in-app/inbox runtime (`/in-app`). |
| [`@archwayai/cmp`](https://www.npmjs.com/package/@archwayai/cmp) | `1.0.0` | [`archway-pixel`](https://github.com/Archway-AI/archway-pixel) | Shopify Customer Privacy API consent management runtime with region rules, Global Privacy Control, Google Consent Mode v2, IAB TCF v2.4 readiness, and headless banner. |
| [`@archwayai/host-kit`](https://www.npmjs.com/package/@archwayai/host-kit) | `0.3.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Shared install, OAuth, webhook replay/signature verification, token custody, tenancy, and privacy lifecycle router for Shopify and Archway Commerce apps. |
| [`@archwayai/workflow-kit`](https://www.npmjs.com/package/@archwayai/workflow-kit) | `0.1.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Dual-runtime durable workflows (`PostgresWorkflowRunner` on Postgres 18 `SKIP LOCKED` + `TemporalWorkflowPort` config seam) with IDs-only payload guards and safe side-effect recovery. |
| [`@archwayai/sender-port`](https://www.npmjs.com/package/@archwayai/sender-port) | `0.3.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Zero-dependency mail delivery port, unified HMAC-SHA256 suppressions (surviving PII erasure), RFC 8058 one-click unsubscribe, deliverability circuit breaker, and Resend/SES feedback parsers. |
| [`@archwayai/pg-scope`](https://www.npmjs.com/package/@archwayai/pg-scope) | `0.1.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Zero-dependency PostgreSQL 18 multi-tenant transaction-local scoping contract, fail-closed `FORCE ROW LEVEL SECURITY` SQL builders, deterministic schema dump normalizer, and conformance gate. |
| [`@archwayai/config-kit`](https://www.npmjs.com/package/@archwayai/config-kit) | `0.2.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Zero-dependency config-as-code v1 envelopes, RFC 8785 canonical JSON hashing, `$secretRef` guards, diff/plan/receipt contracts, `ConfigAdapter` conformance suite, agent-pack verification, and `archway-stack` CLI. |
| [`@archwayai/console-kit`](https://www.npmjs.com/package/@archwayai/console-kit) | `0.2.1` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Zero-dependency Archway Console App Plug-In Standard (`archway.console-app.v1`): manifest validation, DNS-pinned RS256 OIDC JWKS verification, single-store tenant binding, S2S HMAC auth, frame/attention/action contracts, and Console sign-in pages. |
| [`@archwayai/migration-kit`](https://www.npmjs.com/package/@archwayai/migration-kit) | `0.1.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Zero-dependency `archway.migration.v1` backfill validator for six canonical entities, streaming UTF-8 NDJSON parser, deterministic idempotency keys, monotonic watermark conflict checks, and chunked HTTP loader CLI (`archway-migration-load`). |
| [`@archwayai/shadow-sink`](https://www.npmjs.com/package/@archwayai/shadow-sink) | `0.1.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Zero-dependency shadow-soak capture server (`archway-shadow-sink`), drop-in Resend, SES, Twilio, Meta, Shopify mutation, and webhook capture endpoints, Postgres-compatible SQL store adapter, and escaped HTML Shadow Outbox Inspector. |
| [`@archwayai/block-ast`](https://www.npmjs.com/package/@archwayai/block-ast) | `0.1.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Zero-dependency Brand Kit, Component Manifest, and Page and Email Block AST schemas, lock-enforced surgical patch engine, WCAG and security preflight linter, DOM and email signifiers, Shopify OS 2.0 and App Proxy compilers, and MCP contracts. |
| [`@archwayai/app-cli`](https://www.npmjs.com/package/@archwayai/app-cli) | `0.1.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Zero-dependency CLI (`archway-app`) and TypeScript SDK for `archway.app.v1` GitHub-repo apps with starter scaffolding, manifest and SHA-256 digest validation, multi-host install planning, and Shadow live sync. |
| [`@archwayai/connections-spec`](https://www.npmjs.com/package/@archwayai/connections-spec) | `0.3.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | Canonical `archway.event.v1` envelope (61 events across 9 families), consent gate, clock-skew reconciliation, poison-ID guards, and JSON Schema. |
| [`@archwayai/connections-sdk`](https://www.npmjs.com/package/@archwayai/connections-sdk) | `0.3.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | Destination adapter contract, declarative Action Kit, subscription filter AST, credential sources, read-only SQL validator, and contract-test harness. |
| [`@archwayai/connections-destinations`](https://www.npmjs.com/package/@archwayai/connections-destinations) | `0.3.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | First-party destination adapters for Meta CAPI, GA4, Google Ads, Klaviyo, ClickHouse, Slack, PostHog, HubSpot, and signed HTTP Webhooks. |
| [`@archwayai/connections-node`](https://www.npmjs.com/package/@archwayai/connections-node) | `0.2.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | Server-side Node.js / Fetch SDK with batching, retries, consent-first helpers, Segment-compatible ergonomics, and HMAC webhook verification. |
| [`@archwayai/connections-mcp`](https://www.npmjs.com/package/@archwayai/connections-mcp) | `0.2.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | 18-tool MCP JSON-RPC 2.0 `stdio` server (`io.github.Archway-AI/connections-mcp`) and `archway-connections` CLI with offline filter/SQL validation and Decision Card write gates. |
| [`@archwayai/connections-cdp`](https://www.npmjs.com/package/@archwayai/connections-cdp) | `0.1.1` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | Composable CDP core for Archway Connections: Postgres 18 / ClickHouse `WarehouseDriver`, `AudienceIR`, 5-level Privacy Firewall, Profiles/IDR, `JourneyEngine`, and signed-token In-App APIs. |
| [`@archwayai/connections-links`](https://www.npmjs.com/package/@archwayai/connections-links) | `0.1.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | Owned Universal Links (AASA), Android App Links (`assetlinks.json`), branded short URLs, zero-dependency SVG QR codes, and App-Store-compliant deterministic deferred deep links for Archway Connections. |
| [`@archwayai/connections-react-native`](https://www.npmjs.com/package/@archwayai/connections-react-native) | `0.1.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | React Native event capture, Bell Inbox, and Archway Links client for Archway Connections. |
| [`@archwayai/connections-web`](https://www.npmjs.com/package/@archwayai/connections-web) | `0.1.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | Zero-dependency first-party browser SDK for Archway Connections with ITP-resilient first-party storage, click-ID and UTM capture, fail-closed CMP consent adapters, keepalive batch delivery, and a first-party edge proxy handler. |
| [`@archwayai/connections-studio`](https://www.npmjs.com/package/@archwayai/connections-studio) | `0.1.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | Standalone, self-contained operator Studio for Archway Connections with live event inspector, order trace, destinations and money views, governance, and audiences and journeys served as one CSP-nonce document. |
| [`@archwayai/convert-config`](https://www.npmjs.com/package/@archwayai/convert-config) | `0.1.0` | [`archway-convert`](https://github.com/Archway-AI/archway-convert) | Canonical `convert-profile.json` and `archway.convert.config.v1` schema, validator, deterministic export, dry-run diff and plan, idempotent apply service, and `archway-convert-config` CLI for Archway Convert. |
| [`@archwayai/convert-db`](https://www.npmjs.com/package/@archwayai/convert-db) | `0.1.0` | [`archway-convert`](https://github.com/Archway-AI/archway-convert) | PostgreSQL 18 schema, `FORCE ROW LEVEL SECURITY` tenant scoping, and migration runner for Archway Convert. |
| [`@archwayai/convert-landing-pages`](https://www.npmjs.com/package/@archwayai/convert-landing-pages) | `0.1.0` | [`archway-convert`](https://github.com/Archway-AI/archway-convert) | Shoppable MDX landing pages, CRO blocks, edge middleware, section experiments, and server-side funnel attribution for Archway Convert. |
| [`@archwayai/convert-rules-engine`](https://www.npmjs.com/package/@archwayai/convert-rules-engine) | `0.1.0` | [`archway-convert`](https://github.com/Archway-AI/archway-convert) | Deterministic JSON AST merchandising rules evaluator, prebuilt Rust/WASM loader, and HMAC-SHA256 A/B bucketer for Archway Convert. |

---

## Architecture principles

1. **Clean-room open source.** All 13 Growth OS repositories ship under Apache-2.0, with `context-relay` under MIT. Every module installs independently with zero lock-in and passes automated clean-room hygiene checks in CI.
2. **Agent-first, human-governed.** Agents draft, inspect, and prepare work through typed MCP servers and CLIs. Consequential actions route through concise Decision Cards with fail-closed gates, explicit approvals, decline-reason feedback loops, and offline-verifiable hash-chained receipts.
3. **Adopt one component at a time.** Drop `@archwayai/action-ledger` into any agent runtime, `@archwayai/ui` into a React app, `@archwayai/cms-core` and `@archwayai/docs-ui` into a Next.js site, or `@archwayai/pixel` and `@archwayai/host-kit` alongside Shopify or any commerce stack.

---

## Links and community

- [archwayai.com](https://archwayai.com) for product overview, starter themes, and managed cloud early access.
- [npmjs.com/org/archwayai](https://www.npmjs.com/org/archwayai) for all 34 public `@archwayai/*` packages.
- [SECURITY.md](https://github.com/Archway-AI/.github/blob/main/SECURITY.md) for vulnerability disclosure and response policy.
- [CONTRIBUTING.md](https://github.com/Archway-AI/.github/blob/main/CONTRIBUTING.md) for DCO sign-off and contribution standards.
