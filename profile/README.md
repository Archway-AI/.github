# Archway

**Open-source, Apache-2.0, agent-first Growth OS.**

Archway provides modular engines for headless commerce, CRM, durable workflows, customer data, reviews, experimentation, ELT, content, knowledge, and human-in-the-loop agent governance. Adopt one component alongside your current stack, or self-host the public engines with 0% revenue share.

## Try the Growth OS demos (offline simulation vs live multi-engine runner)

### Fast 2-second offline local reference simulation (zero Docker)

Run the [Growth OS order-flow local reference simulation](https://github.com/Archway-AI/.github/tree/main/demos/growth-os-order-flow) on Node 24 with zero external dependencies, Docker containers, or credentials. On local loopback ephemeral ports, it models one `$79.00` gift-card order across Commerce (integer minor-unit pricing and Admin GraphQL readback), Connections (`archway.event.v1` consent delivery and marketing withholding), Flows (refund guardrail pause), and Action Ledger (single-use `war_v1` warrant, replay rejection, and offline SHA-256 receipt verification).

```bash
git clone https://github.com/Archway-AI/.github.git archway-reference-demo
node archway-reference-demo/demos/growth-os-order-flow/demo.mjs
```

### Real live multi-engine Docker + PostgreSQL 18 integration runner

Run the [Growth OS live multi-engine runner](https://github.com/Archway-AI/.github/tree/main/demos/growth-os-live) (`demos/growth-os-live/run.mjs`) to boot three real Archway engines against Docker and PostgreSQL 18 with zero simulated product servers: **Archway Commerce [`v0.1.0-beta.13`](https://github.com/Archway-AI/archway-commerce/releases/tag/v0.1.0-beta.13)** (prebuilt multi-arch GHCR images), **Archway Connections** (PostgreSQL 18 forced RLS + API + Delivery Worker), and **Archway Action Ledger** (PostgreSQL 18 append-only `al_receipts` + governance server). It executes a real hosted checkout for Order `#1001`, verifies GPC consent capping (analytics delivered with valid HMAC-SHA256 signature, marketing blocked with `0` HTTP deliveries), proves fail-closed `pending_approval` (`202`), anti-self-approval (`403`), tampered-digest rejection (`409`), separate-principal Better Auth operator approval minting a single-use `war_v1` warrant, a live Commerce `refundCreate` (`PAID` to `REFUNDED`, gift card `CA$100.00` -> `CA$72.50` -> `CA$100.00`), atomic consume (`200`), replay rejection (`409`), offline 7-link `verifyReceiptChain`, and full container/volume/temp-clone teardown.

```bash
git clone https://github.com/Archway-AI/.github.git archway-growth-os-live
node archway-growth-os-live/demos/growth-os-live/run.mjs
```

For a single-engine live Docker and PostgreSQL 18 walkthrough, boot [Archway Commerce](https://github.com/Archway-AI/archway-commerce) ([`v0.1.0-beta.13`](https://github.com/Archway-AI/archway-commerce/releases/tag/v0.1.0-beta.13)) with `./scripts/quickstart.sh --prebuilt`, export the local `cmk_...` demo owner key printed by quickstart as `ARCHWAY_OWNER_KEY`, and run `node examples/tour.ts --strict --refund` for the repeatable Admin-verified checkout and cleanup refund. As a separate zero-key alternative, `node examples/tour.ts` completes the hosted checkout walkthrough without `ARCHWAY_OWNER_KEY` and creates a non-refunded demo order.

[<img src="https://raw.githubusercontent.com/Archway-AI/archway-commerce/main/docs/assets/checkout-to-refund-demo.gif" alt="Archway Commerce Order #1001 hosted checkout PAID to Merchant Admin REFUNDED demo" width="840" />](https://github.com/Archway-AI/archway-commerce)

*Live walkthrough captured on `v0.1.0-beta.12`: real local Order `#1001` hosted checkout (`PAID`) to Merchant Admin `REFUNDED` and gift card `CA$100 -> CA$72.50 -> CA$100`.*

---

## Flagship products

| | |
|---|---|
| [<img src="https://raw.githubusercontent.com/Archway-AI/archway-commerce/main/docs/assets/storefront-themes.png" alt="Archway Commerce starter storefront themes" width="420" />](https://github.com/Archway-AI/archway-commerce)<br />[**Archway Commerce**](https://github.com/Archway-AI/archway-commerce)<br />Self-hosted headless commerce engine ([`v0.1.0-beta.13`](https://github.com/Archway-AI/archway-commerce/releases/tag/v0.1.0-beta.13) developer beta) with an [auto-generated Shopify `2026-10` compatibility matrix](https://github.com/Archway-AI/archway-commerce/blob/main/docs/compatibility-matrix.md) (`437` implemented, `98` conditional, `49` refused across `584` entries), [bounded exclusions](https://github.com/Archway-AI/archway-commerce/blob/main/docs/shopify-compatibility.md), Rust and WASM functions, and 0% revenue share. | [<img src="https://raw.githubusercontent.com/Archway-AI/archway-flows/main/docs/assets/studio-code-editor.png" alt="Archway Flows Studio QuickJS fraud scoring and Action Ledger approval canvas" width="420" />](https://github.com/Archway-AI/archway-flows)<br />[**Archway Flows**](https://github.com/Archway-AI/archway-flows)<br />Durable automation engine on Temporal, Rust, QuickJS-NG sandbox, Flows Studio, and Action Ledger approvals. |
| [<img src="https://raw.githubusercontent.com/Archway-AI/archway-crm/main/docs/assets/crm-deal-room-portal.png" alt="Archway CRM interactive buyer deal-room portal" width="420" />](https://github.com/Archway-AI/archway-crm)<br />[**Archway CRM**](https://github.com/Archway-AI/archway-crm)<br />B2B AI CRM ([`v2.6.1`](https://github.com/Archway-AI/archway-crm/releases/tag/v2.6.1)) with PostgreSQL 18 forced RLS ([live schema docs](https://github.com/Archway-AI/archway-crm/blob/main/docs/database.md)), Rust and WASM query kernel, governed MCP tools ([live matrix](https://github.com/Archway-AI/archway-crm/blob/main/docs/COMPATIBILITY.md)), and a [live deal-room portal demo](https://portals.crm.archwayai.com/q/demo). | [<img src="https://raw.githubusercontent.com/Archway-AI/archway-connections/main/docs/assets/connections-studio.png" alt="Archway Connections Operator Studio event inspector" width="420" />](https://github.com/Archway-AI/archway-connections)<br />[**Archway Connections**](https://github.com/Archway-AI/archway-connections)<br />Self-hosted event router and composable CDP with 26 first-party destinations, 6 polyglot SDKs, and deterministic replay. |
| [<img src="https://raw.githubusercontent.com/Archway-AI/archway-reviews/main/docs/assets/widgets-showcase.png" alt="Archway Reviews Shadow-DOM storefront widgets" width="420" />](https://github.com/Archway-AI/archway-reviews)<br />[**Archway Reviews**](https://github.com/Archway-AI/archway-reviews)<br />Product reviews, Q&A, verified-buyer proofs, and Shadow-DOM widgets under 25 KB gzipped with zero per-order fees. | [<img src="https://raw.githubusercontent.com/Archway-AI/archway-convert/main/docs/assets/convert-admin.png" alt="Archway Convert admin console with holdout-lift experiments" width="420" />](https://github.com/Archway-AI/archway-convert)<br />[**Archway Convert**](https://github.com/Archway-AI/archway-convert)<br />Storefront upsells and holdout-lift experiments on a Rust and WASM rules kernel and Shopify Functions under 256 KiB. |

---

## Standalone vs Archway Estate Interoperability & 1-Click Codespaces

Every Archway engine and `@archwayai/*` package is built to work standalone without adopting the rest of the estate, while sharing versioned contracts when you compose multiple engines together.

| Mode | How teams adopt it | Contract boundary |
|---|---|---|
| **Standalone (zero lock-in)** | Drop `@archwayai/action-ledger` into any agent runtime, run `archway-connections` alongside Shopify or Segment-style producers, add `archway-reviews` or `archway-convert` to an existing storefront, or install `archway-data` and `archway-kb` as standalone native binaries. | Standard HTTP, GraphQL, MCP `stdio`, npm packages, and single-host Docker Compose or native binaries with zero cross-repo runtime coupling. |
| **Archway Estate (composed)** | Combine engines through explicit versioned envelopes rather than shared mutable databases: storefronts emit `archway.event.v1` through `archway-connections`, durable jobs in `archway-flows` and agents propose high-risk mutations to `archway-action-ledger`, and single-use `war_v1` warrants authorize governed calls against `archway-commerce` or external APIs. | `archway.event.v1` consent-gated routing, RFC 8785 canonical payload digests + `war_v1` warrants + offline SHA-256 receipts, PostgreSQL 18 `FORCE ROW LEVEL SECURITY` (`@archwayai/pg-scope`), `@archwayai/config-kit` config-as-code, and 28 non-colliding loopback ports in [catalog.json](https://github.com/Archway-AI/.github/blob/main/catalog.json). |

### 1-Click GitHub Codespaces

Repositories with a verified `.devcontainer/devcontainer.json` on `main` can launch directly in a browser workspace with one click:

| Repository | Launch workspace |
|---|---|
| [`archway-commerce`](https://github.com/Archway-AI/archway-commerce) | [Open in GitHub Codespaces](https://codespaces.new/Archway-AI/archway-commerce?quickstart=1) |
| [`archway-crm`](https://github.com/Archway-AI/archway-crm) | [Open in GitHub Codespaces](https://codespaces.new/Archway-AI/archway-crm?quickstart=1) |
| [`archway-flows`](https://github.com/Archway-AI/archway-flows) | [Open in GitHub Codespaces](https://codespaces.new/Archway-AI/archway-flows?quickstart=1) |
| [`archway-data`](https://github.com/Archway-AI/archway-data) | [Open in GitHub Codespaces](https://codespaces.new/Archway-AI/archway-data?quickstart=1) |
| [`archway-kb`](https://github.com/Archway-AI/archway-kb) | [Open in GitHub Codespaces](https://codespaces.new/Archway-AI/archway-kb?quickstart=1) |
| [`archway-connections`](https://github.com/Archway-AI/archway-connections) | [Open in GitHub Codespaces](https://codespaces.new/Archway-AI/archway-connections?quickstart=1) |
| [`archway-convert`](https://github.com/Archway-AI/archway-convert) | [Open in GitHub Codespaces](https://codespaces.new/Archway-AI/archway-convert?quickstart=1) |
| [`archway-action-ledger`](https://github.com/Archway-AI/archway-action-ledger) | [Open in GitHub Codespaces](https://codespaces.new/Archway-AI/archway-action-ledger?quickstart=1) |

---

## System architecture

Each layer runs standalone or connects through shared event contracts (`archway.event.v1`), PostgreSQL forced row-level security, and signed Action Ledger warrants.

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
    COM["archway-commerce (Shopify 2026-10 subset)"]
    CRM["archway-crm (PostgreSQL 18 FORCE RLS, Deal Rooms)"]
    REV["archway-reviews (Widgets under 25 KB gzipped)"]
    CONV["archway-convert (Experiments, Upsells)"]
    FLOW["archway-flows (Temporal, QuickJS-NG)"]
    KB["archway-kb (Knowledge Studio, MCP)"]
  end

  subgraph CORE["Shared core and governance"]
    PG[("PostgreSQL 18 FORCE RLS")]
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

## Self-hosted quickstarts (prebuilt images vs local source builds)

Startup times depend on whether a repository pulls prebuilt images or binaries, or builds containers locally from source. Follow each repository's quickstart guide for prerequisites and environment options.

### Prebuilt image and native binary quickstarts

#### Archway Commerce (`v0.1.0-beta.13` prebuilt multi-arch GHCR images)

Boot a seeded store from published `linux/amd64` and `linux/arm64` GHCR images (`ghcr.io/archway-ai/archway-commerce:0.1.0-beta.13` and `ghcr.io/archway-ai/archway-commerce-admin:0.1.0-beta.13`, [`v0.1.0-beta.13` release](https://github.com/Archway-AI/archway-commerce/releases/tag/v0.1.0-beta.13)). In CI release workflow run [`53206525264`](https://github.com/Archway-AI/archway-commerce/actions/runs/53206525264), `verify-candidate` tests candidate digests with workflow credentials, and `verify-prebuilt` logs out of GHCR (`docker logout ghcr.io`) and anonymously pulls and tests published `v0.1.0-beta.13` images on both [`linux/amd64`](https://github.com/Archway-AI/archway-commerce/actions/runs/53206525264/job/164766615526) and [`linux/arm64`](https://github.com/Archway-AI/archway-commerce/actions/runs/53206525264/job/164766615455). In measured Apple Silicon acceptance runs for `v0.1.0-beta.13`, `./scripts/quickstart.sh --prebuilt` completed in `29.7s`, `node examples/tour.ts --strict --refund` completed in `1.73s` cold (`1.16s` warm), release smoke passed `16/16`, CLI doctor passed `8/8` (`0` warnings), PostgreSQL 18 provider matrix passed `22/22`, and public reference conformance passed `3/3` (download time varies with bandwidth and cache state). `ARCHWAY_ALLOW_LIVE_PAYMENTS=0` by default, with zero external payment provider credentials required. Also ships `@archway/commerce-cli` (`doctor --demo --json`), `@archway-ai/mcp`, 3 runnable example apps (`examples/shopify-app-webhook-loop`, `examples/shopify-import-rehearsal`, `examples/storefront-to-refund`), and 3 public reference conformance suites (`conformance/reference/`). See the [Archway Commerce quickstart](https://github.com/Archway-AI/archway-commerce#readme), the [auto-generated compatibility matrix](https://github.com/Archway-AI/archway-commerce/blob/main/docs/compatibility-matrix.md) (`437` implemented, `98` conditional, `49` refused across `584` entries; Admin GraphQL `370` implemented, `85` conditional), and [bounded Shopify exclusions](https://github.com/Archway-AI/archway-commerce/blob/main/docs/shopify-compatibility.md).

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

Zero-key alternative (skips `ARCHWAY_OWNER_KEY` and Admin GraphQL refund verification; creates a non-refunded demo order):

```bash
node examples/tour.ts
```

#### Archway Data (`v0.3.0` native binary)

Download a prebuilt single binary for macOS arm64, Linux x86_64, or Linux arm64 from the [v0.3.0 release](https://github.com/Archway-AI/archway-data/releases/tag/v0.3.0), verify its checksum against `SHA256SUMS.txt` (Homebrew formula `archway-data.rb` is also on the release page), and extract the binary into `./bin` so it does not collide with cloning the pinned `v0.3.0` starter fixtures into `./archway-data`. The offline Shopify starter runs with no credentials. See the [Archway Data quickstart](https://github.com/Archway-AI/archway-data#readme) and the [hosted Data quickstart guide](https://www.archwayai.com/docs/data-quickstart).

```bash
# macOS arm64 archive shown. Linux x86_64 and arm64 archives are on the v0.3.0 release page.
(
  mkdir -p bin &&
  curl -fsSLO https://github.com/Archway-AI/archway-data/releases/download/v0.3.0/archway-data-v0.3.0-aarch64-apple-darwin.tar.gz &&
  curl -fsSLO https://github.com/Archway-AI/archway-data/releases/download/v0.3.0/SHA256SUMS.txt &&
  checksum_line="$(grep -E '^[0-9a-fA-F]{64}[[:space:]]+\*?archway-data-v0\.3\.0-aarch64-apple-darwin\.tar\.gz$' SHA256SUMS.txt)" &&
  if command -v sha256sum >/dev/null 2>&1; then
    printf '%s\n' "$checksum_line" | sha256sum -c -
  else
    printf '%s\n' "$checksum_line" | shasum -a 256 -c -
  fi &&
  tar -xzf archway-data-v0.3.0-aarch64-apple-darwin.tar.gz -C bin &&
  git clone --depth 1 --branch v0.3.0 https://github.com/Archway-AI/archway-data.git &&
  cd archway-data &&
  ../bin/archway-data validate --manifest fixtures/shopify-starter-manifest.example.json &&
  ../bin/archway-data test-connector --spec fixtures/sources/shopify.rest.json --fixtures fixtures/shopify
)
```

### Prebuilt GHCR auto-probe with local build fallback

#### Archway Flows

Start Temporal, the Rust worker, the QuickJS-NG sandbox, PostgreSQL 18, the bundled Commerce MCP sidecar, and Flows Studio. By default, `./deploy/single-host/up.sh` auto-probes prebuilt multi-arch (`linux/amd64`, `linux/arm64`) GHCR images via `docker-compose.prebuilt.yml` (default tag `edge`, pullable once GHCR packages are public or after `docker login ghcr.io`) and falls back automatically to a local source build via `compose.quickstart.yml` if image inspection or pull fails. Pass `--prebuilt` (with optional `--tag <tag>`) to require GHCR pulls, or `--build` to force a local source build. See the [Archway Flows quickstart](https://github.com/Archway-AI/archway-flows#readme) and the [hosted Flows quickstart guide](https://www.archwayai.com/docs/flows-quickstart).

```bash
git clone https://github.com/Archway-AI/archway-flows.git
cd archway-flows
./deploy/single-host/up.sh
```

### Local source-build Docker Compose quickstarts

The stacks below build application containers locally on first run, so initial startup takes several minutes depending on CPU and Docker layer cache.

#### Archway CRM

Explore the [live buyer deal-room portal demo](https://portals.crm.archwayai.com/q/demo), or build and start a seeded self-hosted stack on PostgreSQL 18. See the [Archway CRM quickstart](https://github.com/Archway-AI/archway-crm#readme) and the [hosted CRM quickstart guide](https://www.archwayai.com/docs/crm-quickstart).

```bash
git clone https://github.com/Archway-AI/archway-crm.git
cd archway-crm
./deploy/single-host/up.sh --seed
```

#### Archway Connections

Build and start the event router, consent gate, delivery worker, and Operator Studio with 26 first-party destinations and 6 polyglot SDKs. See the [Archway Connections quickstart](https://github.com/Archway-AI/archway-connections#readme).

```bash
git clone https://github.com/Archway-AI/archway-connections.git
cd archway-connections
./scripts/quickstart.sh
```

#### Archway Reviews and Archway Convert

Build and run [Archway Reviews](https://github.com/Archway-AI/archway-reviews#readme) for Shadow-DOM widgets under 25 KB gzipped with zero per-order fees, or [Archway Convert](https://github.com/Archway-AI/archway-convert#readme) for a Rust and WASM rules kernel, Shopify Functions under 256 KiB, and holdout-lift experiments. Both now ship a zero-credential one-command live PostgreSQL 18 demo ([Reviews `scripts/demo-live.sh`](https://github.com/Archway-AI/archway-reviews/blob/main/scripts/demo-live.sh) and [Convert `scripts/demo-live.sh`](https://github.com/Archway-AI/archway-convert/blob/main/scripts/demo-live.sh)) alongside their Docker Compose sample and preview Studio modes.

```bash
# Archway Reviews
git clone https://github.com/Archway-AI/archway-reviews.git
cd archway-reviews
./scripts/quickstart.sh && docker compose up -d --build --wait
./scripts/demo-live.sh

# Archway Convert
git clone https://github.com/Archway-AI/archway-convert.git
cd archway-convert
./scripts/quickstart.sh && docker compose up -d --build --wait
./scripts/demo-live.sh
```

#### GitHub-repo apps (`@archwayai/app-cli`)

Create and validate an `archway.app.v1` repository directly from npm. See the [Archway Growth Kit quickstart](https://github.com/Archway-AI/archway-growth-kit#readme).

```bash
npx @archwayai/app-cli init ./my-app --template function --slug my-vip-discount
npx @archwayai/app-cli validate ./my-app
```

---

## Default local ports

The 28 cataloged ports across 8 stacks in [catalog.json](https://github.com/Archway-AI/.github/blob/main/catalog.json) use distinct default loopback bindings so those services can run side by side on one machine without conflicting with each other. CI checks [catalog.json](https://github.com/Archway-AI/.github/blob/main/catalog.json) with [verify-profile.mjs](https://github.com/Archway-AI/.github/blob/main/scripts/verify-profile.mjs) to prevent collisions across these 28 cataloged single-host, app, and dev-only Compose ports.

| Repository | Default host ports (127.0.0.1) | PostgreSQL |
|---|---|---|
| [`archway-commerce`](https://github.com/Archway-AI/archway-commerce) | Engine `4318`, Admin `3713` | PostgreSQL 18 (container network) |
| [`archway-reviews`](https://github.com/Archway-AI/archway-reviews) | API `3000`, Studio `4421`, PostgreSQL `5442` | PostgreSQL 18 |
| [`archway-convert`](https://github.com/Archway-AI/archway-convert) | API `4420`, Admin `3197`, PostgreSQL `5443` | PostgreSQL 18 |
| [`archway-flows`](https://github.com/Archway-AI/archway-flows) | API `4101`, Studio `4102`, Commerce MCP `4105`, Temporal gRPC `7233`, Temporal UI `8233`, PostgreSQL `5439` | PostgreSQL 18 |
| [`archway-crm`](https://github.com/Archway-AI/archway-crm) | Single-host Compose: API `4201`, App `3020`, Portals `4321` (optional Temporal UI `8234`). Dev Compose only: PostgreSQL `5441`, Temporal gRPC `7235` | PostgreSQL 18 |
| [`archway-connections`](https://github.com/Archway-AI/archway-connections) | API `8787`, PostgreSQL `54418` (optional ClickHouse HTTP `18123`, Native `19000`) | PostgreSQL 18 |
| [`archway-action-ledger`](https://github.com/Archway-AI/archway-action-ledger) | Server `4100`, Cockpit `4111`, PostgreSQL `54329` | PostgreSQL 18 Alpine |
| [`archway-data`](https://github.com/Archway-AI/archway-data) | Dashboard `4120` | None (embedded DuckDB) |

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

Run the content CLI or MCP `stdio` server directly against any MDX content repository.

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

## Public open-source scope vs private companions

Archway publishes 13 core Growth OS repositories plus 3 companion public repositories (16 total in [catalog.json](https://github.com/Archway-AI/.github/blob/main/catalog.json)). Core multi-tenant engines enforce PostgreSQL 18 `FORCE ROW LEVEL SECURITY` across every tenant table (see each repository's database docs for live schema counts), while Action Ledger uses PostgreSQL 18 Alpine in its local Compose file.

### Core Growth OS repositories (13, Apache-2.0)

| Repository | Focus |
|---|---|
| [`archway-commerce`](https://github.com/Archway-AI/archway-commerce) | Self-hosted headless commerce engine ([`v0.1.0-beta.13`](https://github.com/Archway-AI/archway-commerce/releases/tag/v0.1.0-beta.13) developer beta, `ARCHWAY_ALLOW_LIVE_PAYMENTS=0` by default), hosted checkout, merchant admin, `@archway/commerce-cli`, `@archway-ai/mcp`, [auto-generated Shopify `2026-10` compatibility matrix](https://github.com/Archway-AI/archway-commerce/blob/main/docs/compatibility-matrix.md) (`437` implemented, `98` conditional, `49` refused across `584` entries; Admin GraphQL `370` implemented, `85` conditional), Rust and WASM functions, GitHub-repo apps, 3 public reference conformance suites, 3 runnable example apps, 7 Storefront cart + 23 Customer Account fixtures (`111` Storefront with optional companion oracle), 231 forced RLS tables, and 0% revenue share. [Bounded exclusions](https://github.com/Archway-AI/archway-commerce/blob/main/docs/shopify-compatibility.md) omit Liquid themes, Shop Pay, Shopify POS, and full legacy REST parity. |
| [`archway-crm`](https://github.com/Archway-AI/archway-crm) | Agent-driven B2B CRM ([`v2.6.1`](https://github.com/Archway-AI/archway-crm/releases/tag/v2.6.1) release; PostgreSQL 18 `FORCE ROW LEVEL SECURITY` on every tenant table, see [`docs/database.md`](https://github.com/Archway-AI/archway-crm/blob/main/docs/database.md) for live `main` migration and table counts), Rust and WASM query kernel, Next.js 16, Astro 5 deal-room portals, and a default-deny MCP `2025-06-18` server (see [`docs/COMPATIBILITY.md`](https://github.com/Archway-AI/archway-crm/blob/main/docs/COMPATIBILITY.md) for live tool counts). |
| [`archway-flows`](https://github.com/Archway-AI/archway-flows) | Durable, governed automation engine on Temporal, Rust, QuickJS-NG sandbox, 12 forced PostgreSQL 18 RLS tables, MCP, and Action Ledger. |
| [`archway-data`](https://github.com/Archway-AI/archway-data) | Single-binary Rust ELT engine (`v0.3.0`), warm dlt worker pool, native REST, SQL, and CDC connectors, embedded DuckDB DAG executor, and MCP server. |
| [`archway-kb`](https://github.com/Archway-AI/archway-kb) | Governed knowledge engine (`archway.kb.v1`, [`v0.1.1`](https://github.com/Archway-AI/archway-kb/releases/tag/v0.1.1) prebuilt macOS and Linux binaries with `SHA256SUMS.txt` and `archway-kb.rb`), Rust CLI, MCP, and HTTP server, PostgreSQL 18 forced RLS contract, and browser Knowledge Studio ([hosted KB quickstart guide](https://www.archwayai.com/docs/kb-quickstart)). |
| [`archway-connections`](https://github.com/Archway-AI/archway-connections) | Event router, consent gate, Reverse ETL, composable CDP core, 26 first-party destinations, 6 polyglot SDKs, 82 forced PostgreSQL 18 RLS tables (all 9 `SECURITY DEFINER` functions pinned to `SET search_path = pg_catalog, pg_temp` via migration `0050` with CI gate enforcement), Operator Studio, and MCP server. |
| [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Shared commerce app CLI, host adapters, durable workflows, PostgreSQL 18 RLS scoping (`@archwayai/pg-scope`), config-as-code, and mail suppressions. |
| [`archway-action-ledger`](https://github.com/Archway-AI/archway-action-ledger) | Approvals, spend caps, kill switches, single-use `war_v1` warrants, and offline-verifiable hash-chained receipts for AI agents. |
| [`archway-ui`](https://github.com/Archway-AI/archway-ui) | React 19 design system, composable AppShell, CSP-safe persistence, and human-in-the-loop agent UI components. |
| [`archway-content`](https://github.com/Archway-AI/archway-content) | Git-native headless MDX content core, scoped docs, help, and blog UI, lossless MDX blocks, and MCP server. |
| [`archway-pixel`](https://github.com/Archway-AI/archway-pixel) | First-party browser analytics (`archway.event.v1`) and consent management (CMP) compatible with Shopify Customer Events and GA4. |
| [`archway-reviews`](https://github.com/Archway-AI/archway-reviews) | Self-hosted product reviews, Q&A, verified-buyer proofs, Shadow-DOM storefront widgets under 25 KB gzipped, 97 forced PostgreSQL 18 RLS tables, zero-credential `./scripts/demo-live.sh` live PostgreSQL 18 demo, and config-as-code with zero per-order fees. |
| [`archway-convert`](https://github.com/Archway-AI/archway-convert) | Self-hosted storefront experimentation, upsells, and holdout-lift attribution with a Rust and WASM rules kernel, Shopify Functions under 256 KiB, 30 forced PostgreSQL 18 RLS tables, zero-credential `./scripts/demo-live.sh` live PostgreSQL 18 demo, and config-as-code. |

### Companion public repositories (3)

- [`archway-connections-swift`](https://github.com/Archway-AI/archway-connections-swift) (Apache-2.0) distributes the Swift Package Manager iOS and macOS SDK synchronized from `archway-connections/sdks/ios`.
- [`context-relay`](https://github.com/Archway-AI/context-relay) (MIT) provides an evidence-preserving context compression CLI for agent workflows.
- [`.github`](https://github.com/Archway-AI/.github) (Apache-2.0) hosts this organization profile, SHA-pinned composite GitHub Actions, the single-source [catalog.json](https://github.com/Archway-AI/.github/blob/main/catalog.json), the fast offline [Growth OS order-flow local reference simulation](https://github.com/Archway-AI/.github/tree/main/demos/growth-os-order-flow), and the [Growth OS live multi-engine Docker + PostgreSQL 18 runner](https://github.com/Archway-AI/.github/tree/main/demos/growth-os-live).

### Private Cloud and Enterprise companions (not open source)

Six additional applications remain private for managed Archway Cloud and Enterprise pilots: `archway-subscriptions`, `archway-campaigns`, `archway-attribution`, `archway-helpdesk`, `archway-console`, and `archway-storefront-astro`. Self-hosting covers the public repositories listed above. Managed Cloud hosting is invitation-only.

---

## Live public packages (`@archwayai/*` on npm)

Every public Archway package is published under the `@archwayai` scope on `registry.npmjs.org` under Apache-2.0, with zero private registry tokens required. Package versions and repository links below are verified in CI against [catalog.json](https://github.com/Archway-AI/.github/blob/main/catalog.json).

| Package | Version | Repository | What it does |
|---|---|---|---|
| [`@archwayai/action-ledger`](https://www.npmjs.com/package/@archwayai/action-ledger) | `0.2.1` | [`archway-action-ledger`](https://github.com/Archway-AI/archway-action-ledger) | Hook-in governance SDK (`ledger.govern`), Vercel AI SDK `governedTool`, stateless MCP server (`io.github.Archway-AI/action-ledger`), and `action-ledger` CLI for human-approved agent actions and offline-verifiable receipts. |
| [`@archwayai/action-ledger-core`](https://www.npmjs.com/package/@archwayai/action-ledger-core) | `0.2.1` | [`archway-action-ledger`](https://github.com/Archway-AI/archway-action-ledger) | Pure TypeScript RFC 8785 canonical digests, policy floors, signed single-use execution warrants, and offline-verifiable hash-chained receipts. |
| [`@archwayai/action-ledger-server`](https://www.npmjs.com/package/@archwayai/action-ledger-server) | `0.2.1` | [`archway-action-ledger`](https://github.com/Archway-AI/archway-action-ledger) | Hono HTTP governance server, Better Auth organization and agent identity, PostgreSQL RLS, append-only receipt ledger, and Slack Model D approval courier. |
| [`@archwayai/ui`](https://www.npmjs.com/package/@archwayai/ui) | `0.15.1` | [`archway-ui`](https://github.com/Archway-AI/archway-ui) | Design tokens, composable Radix and React 19 AppShell, CSP-hashed pre-paint persistence, and human-in-the-loop UI components (`DecisionCard`, `ImpactPreview`, fail-closed `EvidenceThumb`, `ExecutiveAwarenessList`). |
| [`@archwayai/cms-core`](https://www.npmjs.com/package/@archwayai/cms-core) | `1.2.0` | [`archway-content`](https://github.com/Archway-AI/archway-content) | Design-free Git-native MDX content engine with pluggable content types, Velite schema builder, lint and publish gates, GEO and AEO extractors, `/llms.txt` builders, static search, and optional runtime Blob projection. |
| [`@archwayai/docs-ui`](https://www.npmjs.com/package/@archwayai/docs-ui) | `1.3.1` | [`archway-content`](https://github.com/Archway-AI/archway-content) | Scoped React 19 and Next 16 UI components for docs, help centers, changelogs, and blogs with 8 built-in WCAG-verified themes, `defineDsTheme()`, and `DsDataTable`. |
| [`@archwayai/mdx-blocks`](https://www.npmjs.com/package/@archwayai/mdx-blocks) | `1.0.2` | [`archway-content`](https://github.com/Archway-AI/archway-content) | Lossless, UI-free bridge between MDX and structured blocks (`VBlock[]`) with byte-exact `rawMdx` preservation and `validateMdx()`. |
| [`@archwayai/cms-mcp`](https://www.npmjs.com/package/@archwayai/cms-mcp) | `1.0.1` | [`archway-content`](https://github.com/Archway-AI/archway-content) | Zero-dependency MCP JSON-RPC 2.0 `stdio` server (`archway-cms-mcp`, listed on the Official MCP Registry as `io.github.Archway-AI/cms-mcp`) and CLI (`archway-cms`) with 9 read-only tools, 2 resources, and 2 draft-only write tools gated behind two-key Decision Cards. |
| [`@archwayai/pixel`](https://www.npmjs.com/package/@archwayai/pixel) | `3.1.1` | [`archway-pixel`](https://github.com/Archway-AI/archway-pixel) | First-party browser analytics (`archway.event.v1`) with Shopify Customer Events, Hydrogen, React, 2-way GA4 and GTM adapters, opt-in plugin bus (`/plugins`), and in-app inbox runtime (`/in-app`). |
| [`@archwayai/cmp`](https://www.npmjs.com/package/@archwayai/cmp) | `1.0.0` | [`archway-pixel`](https://github.com/Archway-AI/archway-pixel) | Shopify Customer Privacy API consent management runtime with region rules, Global Privacy Control, Google Consent Mode v2, IAB TCF v2.4 readiness, and headless banner. |
| [`@archwayai/host-kit`](https://www.npmjs.com/package/@archwayai/host-kit) | `0.3.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Shared install, OAuth, webhook replay and signature verification, token custody, tenancy, and privacy lifecycle router for Shopify and Archway Commerce apps. |
| [`@archwayai/workflow-kit`](https://www.npmjs.com/package/@archwayai/workflow-kit) | `0.1.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Dual-runtime durable workflows (`PostgresWorkflowRunner` on PostgreSQL 18 `SKIP LOCKED` and `TemporalWorkflowPort` config seam) with IDs-only payload guards and safe side-effect recovery. |
| [`@archwayai/sender-port`](https://www.npmjs.com/package/@archwayai/sender-port) | `0.3.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Zero-dependency mail delivery port, unified HMAC-SHA256 suppressions surviving PII erasure, RFC 8058 one-click unsubscribe, deliverability circuit breaker, and Resend and SES feedback parsers. |
| [`@archwayai/pg-scope`](https://www.npmjs.com/package/@archwayai/pg-scope) | `0.1.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Zero-dependency PostgreSQL 18 multi-tenant transaction-local scoping contract, fail-closed `FORCE ROW LEVEL SECURITY` SQL builders, deterministic schema dump normalizer, and conformance gate. |
| [`@archwayai/config-kit`](https://www.npmjs.com/package/@archwayai/config-kit) | `0.2.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Zero-dependency config-as-code v1 envelopes, RFC 8785 canonical JSON hashing, `$secretRef` guards, diff, plan, and receipt contracts, `ConfigAdapter` conformance suite, agent-pack verification, and `archway-stack` CLI. |
| [`@archwayai/console-kit`](https://www.npmjs.com/package/@archwayai/console-kit) | `0.2.1` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Zero-dependency Archway Console App Plug-In Standard (`archway.console-app.v1`) covering manifest validation, DNS-pinned RS256 OIDC JWKS verification, single-store tenant binding, S2S HMAC auth, frame and attention contracts, and Console sign-in pages. |
| [`@archwayai/migration-kit`](https://www.npmjs.com/package/@archwayai/migration-kit) | `0.1.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Zero-dependency `archway.migration.v1` backfill validator for six canonical entities, streaming UTF-8 NDJSON parser, deterministic idempotency keys, monotonic watermark conflict checks, and chunked HTTP loader CLI (`archway-migration-load`). |
| [`@archwayai/shadow-sink`](https://www.npmjs.com/package/@archwayai/shadow-sink) | `0.1.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Zero-dependency shadow-soak capture server (`archway-shadow-sink`), drop-in Resend, SES, Twilio, Meta, Shopify mutation, and webhook capture endpoints, PostgreSQL-compatible SQL store adapter, and escaped HTML Shadow Outbox Inspector. |
| [`@archwayai/block-ast`](https://www.npmjs.com/package/@archwayai/block-ast) | `0.1.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Zero-dependency Brand Kit, Component Manifest, and Page and Email Block AST schemas, lock-enforced surgical patch engine, WCAG and security preflight linter, DOM and email signifiers, Shopify OS 2.0 and App Proxy compilers, and MCP contracts. |
| [`@archwayai/app-cli`](https://www.npmjs.com/package/@archwayai/app-cli) | `0.1.0` | [`archway-growth-kit`](https://github.com/Archway-AI/archway-growth-kit) | Zero-dependency CLI (`archway-app`) and TypeScript SDK for `archway.app.v1` GitHub-repo apps with starter setup, manifest and SHA-256 digest validation, multi-host install planning, and Shadow live sync. |
| [`@archwayai/connections-spec`](https://www.npmjs.com/package/@archwayai/connections-spec) | `0.3.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | Canonical `archway.event.v1` envelope (61 events across 9 families), consent gate, clock-skew reconciliation, poison-ID guards, and JSON Schema. |
| [`@archwayai/connections-sdk`](https://www.npmjs.com/package/@archwayai/connections-sdk) | `0.3.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | Destination adapter contract, declarative Action Kit, subscription filter AST, credential sources, read-only SQL validator, and contract-test runner. |
| [`@archwayai/connections-destinations`](https://www.npmjs.com/package/@archwayai/connections-destinations) | `0.3.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | First-party destination adapters for Meta CAPI, GA4, Google Ads, Klaviyo, ClickHouse, Slack, PostHog, HubSpot, and signed HTTP Webhooks. |
| [`@archwayai/connections-node`](https://www.npmjs.com/package/@archwayai/connections-node) | `0.2.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | Server-side Node.js and Fetch SDK with batching, retries, consent-first helpers, Segment-compatible ergonomics, and HMAC webhook verification. |
| [`@archwayai/connections-mcp`](https://www.npmjs.com/package/@archwayai/connections-mcp) | `0.2.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | 18-tool MCP JSON-RPC 2.0 `stdio` server (`io.github.Archway-AI/connections-mcp`) and `archway-connections` CLI with offline filter and SQL validation and Decision Card write gates. |
| [`@archwayai/connections-cdp`](https://www.npmjs.com/package/@archwayai/connections-cdp) | `0.1.1` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | Composable CDP core for Archway Connections with PostgreSQL 18 and ClickHouse `WarehouseDriver`, `AudienceIR`, 5-level Privacy Firewall, Profiles and IDR, `JourneyEngine`, and signed-token In-App APIs. |
| [`@archwayai/connections-links`](https://www.npmjs.com/package/@archwayai/connections-links) | `0.1.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | Owned Universal Links (AASA), Android App Links (`assetlinks.json`), branded short URLs, zero-dependency SVG QR codes, and App-Store-compliant deterministic deferred deep links for Archway Connections. |
| [`@archwayai/connections-react-native`](https://www.npmjs.com/package/@archwayai/connections-react-native) | `0.1.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | React Native event capture, Bell Inbox, and Archway Links client for Archway Connections. |
| [`@archwayai/connections-web`](https://www.npmjs.com/package/@archwayai/connections-web) | `0.1.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | Zero-dependency first-party browser SDK for Archway Connections with ITP-resilient first-party storage, click-ID and UTM capture, fail-closed CMP consent adapters, keepalive batch delivery, and a first-party edge proxy handler. |
| [`@archwayai/connections-studio`](https://www.npmjs.com/package/@archwayai/connections-studio) | `0.1.0` | [`archway-connections`](https://github.com/Archway-AI/archway-connections) | Standalone, self-contained operator Studio for Archway Connections with live event inspector, order trace, destinations and money views, governance, and audiences and journeys served as one CSP-nonce document. |
| [`@archwayai/convert-config`](https://www.npmjs.com/package/@archwayai/convert-config) | `0.1.0` | [`archway-convert`](https://github.com/Archway-AI/archway-convert) | Canonical `convert-profile.json` and `archway.convert.config.v1` schema, validator, deterministic export, dry-run diff and plan, idempotent apply service, and `archway-convert-config` CLI for Archway Convert. |
| [`@archwayai/convert-db`](https://www.npmjs.com/package/@archwayai/convert-db) | `0.1.0` | [`archway-convert`](https://github.com/Archway-AI/archway-convert) | PostgreSQL 18 schema, `FORCE ROW LEVEL SECURITY` tenant scoping, and migration runner for Archway Convert. |
| [`@archwayai/convert-landing-pages`](https://www.npmjs.com/package/@archwayai/convert-landing-pages) | `0.1.0` | [`archway-convert`](https://github.com/Archway-AI/archway-convert) | Shoppable MDX landing pages, CRO blocks, edge middleware, section experiments, and server-side funnel attribution for Archway Convert. |
| [`@archwayai/convert-rules-engine`](https://www.npmjs.com/package/@archwayai/convert-rules-engine) | `0.1.0` | [`archway-convert`](https://github.com/Archway-AI/archway-convert) | Deterministic JSON AST merchandising rules evaluator, prebuilt Rust and WASM loader, and HMAC-SHA256 A/B bucketer for Archway Convert. |

---

## Architecture principles

1. **Clean-room open source.** All 13 core Growth OS repositories, `archway-connections-swift`, and `.github` ship under Apache-2.0, with `context-relay` under MIT. Every module installs independently with zero lock-in and passes automated clean-room hygiene checks in CI.
2. **Agent-first, human-governed.** Agents draft, inspect, and prepare work through typed MCP servers and CLIs. Consequential actions route through Decision Cards with fail-closed gates, explicit approvals, decline-reason feedback loops, and offline-verifiable hash-chained receipts.
3. **Adopt one component at a time.** Drop `@archwayai/action-ledger` into any agent runtime, `@archwayai/ui` into a React app, `@archwayai/cms-core` and `@archwayai/docs-ui` into a Next.js site, or `@archwayai/pixel` and `@archwayai/host-kit` alongside Shopify or another commerce stack.

---

## Links and community

- [archwayai.com](https://archwayai.com) for product overview, starter themes, and managed cloud early access.
- Hosted quickstart guides on [archwayai.com](https://www.archwayai.com): [Flows](https://www.archwayai.com/docs/flows-quickstart), [CRM](https://www.archwayai.com/docs/crm-quickstart), [KB](https://www.archwayai.com/docs/kb-quickstart), and [Data](https://www.archwayai.com/docs/data-quickstart).
- [npmjs.com/org/archwayai](https://www.npmjs.com/org/archwayai) for all 34 public `@archwayai/*` packages.
- [catalog.json](https://github.com/Archway-AI/.github/blob/main/catalog.json) for the single-source machine-readable inventory of repositories, ports, releases, and packages.
- [SECURITY.md](https://github.com/Archway-AI/.github/blob/main/SECURITY.md) for vulnerability disclosure and response policy.
- [CONTRIBUTING.md](https://github.com/Archway-AI/.github/blob/main/CONTRIBUTING.md) for DCO sign-off and contribution standards.
