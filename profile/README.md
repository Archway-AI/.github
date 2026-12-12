# Archway

**Open-source, Apache-2.0, agent-first Growth OS.**

Modular building blocks for modern commerce, content, telemetry, event routing, and human-in-the-loop agent workflows — designed so teams can adopt a single wedge alongside their existing stack or compose the full platform.

---

## Live Public Packages (`@archwayai/*` on npm)

Every public Archway package is published under the `@archwayai` scope on **`registry.npmjs.org`** under **Apache-2.0** — zero private registry tokens required.

| Package | Version | Repository | What It Does |
|---|---|---|---|
| [`@archwayai/ui`](https://www.npmjs.com/package/@archwayai/ui) | `0.2.0` | [`archway-ui`](https://github.com/Archway-AI/archway-ui) | Design tokens, composable Radix/React 19 AppShell, CSP-hashed pre-paint persistence, and agent-first HITL primitives (`DecisionCard`, fail-closed `EvidenceThumb`, `ExecutiveAwarenessList`). |
| [`@archwayai/cms-core`](https://www.npmjs.com/package/@archwayai/cms-core) | `1.1.0` | [`archway-content`](https://github.com/Archway-AI/archway-content) | Design-free Git-native MDX content engine: pluggable content types, Velite schema builder, lint & publish gates, GEO/AEO extractors, `/llms.txt` builders, static search, and optional runtime Blob projection. |
| [`@archwayai/docs-ui`](https://www.npmjs.com/package/@archwayai/docs-ui) | `1.0.1` | [`archway-content`](https://github.com/Archway-AI/archway-content) | Scoped React 19 / Next 16 UI system for docs, help centers, changelogs, and blogs with 8 built-in WCAG-verified themes, `defineDsTheme()`, and `DsDataTable`. |
| [`@archwayai/mdx-blocks`](https://www.npmjs.com/package/@archwayai/mdx-blocks) | `1.0.0` | [`archway-content`](https://github.com/Archway-AI/archway-content) | Lossless, UI-free MDX ↔ structured block (`VBlock[]`) bridge with byte-exact `rawMdx` preservation and `validateMdx()`. |
| [`@archwayai/cms-mcp`](https://www.npmjs.com/package/@archwayai/cms-mcp) | `1.0.0` | [`archway-content`](https://github.com/Archway-AI/archway-content) | Zero-dependency MCP JSON-RPC 2.0 `stdio` server (`archway-cms-mcp`) and CLI (`archway-cms`) with 9 read-only tools, 2 resources, and 2 draft-only write tools gated behind two-key Decision Cards. |
| [`@archwayai/cmp`](https://www.npmjs.com/package/@archwayai/cmp) | `1.0.0` | *(public repo publishing soon)* | Consent management runtime with explicit consent state transitions and regional policy hooks. |
| [`@archwayai/pixel`](https://www.npmjs.com/package/@archwayai/pixel) | `3.0.0` | *(public repo publishing soon)* | Privacy-first browser/web event pixel wired to consent state and first-party ingestion. |
| [`@archwayai/connections-spec`](https://www.npmjs.com/package/@archwayai/connections-spec) | `0.1.0` | *(public repo publishing soon)* | Canonical event schema, identity resolution contracts, and privacy/erasure envelopes. |
| [`@archwayai/connections-sdk`](https://www.npmjs.com/package/@archwayai/connections-sdk) | `0.1.0` | *(public repo publishing soon)* | Server & edge SDK for emitting, batching, and validating typed Growth OS events. |
| [`@archwayai/connections-destinations`](https://www.npmjs.com/package/@archwayai/connections-destinations) | `0.1.0` | *(public repo publishing soon)* | Modular destination adapters and action contracts for outbound event routing. |

---

## Quickstarts

### Design System & Human-in-the-Loop UI

```bash
pnpm add @archwayai/ui
```

```tsx
import { DecisionCard, EvidenceThumb } from '@archwayai/ui/decision';
import '@archwayai/ui/styles.css';
```

### Git-Native Headless CMS, Docs UI & Agent MCP Server

```bash
pnpm add @archwayai/cms-core @archwayai/docs-ui @archwayai/mdx-blocks
```

Run the agent-first content CLI or MCP `stdio` server directly against any MDX content repository:

```bash
npx -y -p @archwayai/cms-mcp archway-cms --help
```

Configure in any MCP-compatible client (read-only by default; mutations are draft-only and require explicit two-key confirmation):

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

## Architecture Principles

1. **Apache-2.0 clean-room open source** — Every public module is independently installable, zero-lock-in, and verified against automated clean-room hygiene checks in CI.
2. **Agent-first, human-governed** — Agents draft, inspect, and prepare work through typed MCP servers and CLIs; consequential actions flow through concise **Decision Cards** with fail-closed gates, explicit approvals, decline-reason feedback loops, and auditable receipts.
3. **Adopt one wedge at a time** — Drop `@archwayai/ui` into an existing React app, `@archwayai/cms-core` + `@archwayai/docs-ui` into a Next.js site, or `@archwayai/pixel` + `@archwayai/connections-*` alongside Shopify or any web stack.

---

## Links & Community

- **Website:** [archwayai.com](https://archwayai.com)
- **npm Organization:** [npmjs.com/org/archwayai](https://www.npmjs.com/org/archwayai)
- **Security Policy:** [SECURITY.md](https://github.com/Archway-AI/.github/blob/main/SECURITY.md)
- **Contributing:** [CONTRIBUTING.md](https://github.com/Archway-AI/.github/blob/main/CONTRIBUTING.md)
