# Contributing to Archway

Thank you for contributing to Archway's open-source packages and repositories.

## License & Developer Certificate of Origin (DCO)

All public Archway repositories are licensed under **Apache-2.0**. Contributions are accepted under Apache-2.0 Section 5 without a separate CLA. Please sign off commits with the Developer Certificate of Origin:

```bash
git commit -s -m "feat: concise description"
```

## Development Baseline

- **TypeScript / JavaScript Packages (`@archwayai/*`):** Node.js `>=22.6` (CI validates Node 24 and Node 26) and `pnpm >=10`. Keep public npm packages pure ESM TypeScript with zero native-build friction unless a benchmarked WASM kernel is explicitly required.
- **Rust Crates & WASM Kernels:** Use Rust for deterministic financial/pricing/billing kernels, bounded WASM extension hosts, and local daemons where correctness, replayability, or measured throughput justifies it. Require a measured bottleneck or cross-language determinism win before rewriting working TypeScript. Enforce `cargo-deny` (Apache-2.0/MIT-compatible licenses and RustSec advisories) and reproducible WASM checks in CI.
- **Third-Party SDKs:** Prefer the best-supported official vendor SDK for external APIs (billing, commerce, messaging, ad platforms) while keeping business calculations in deterministic Archway modules.
- **Cross-Language Conformance:** Shared contracts (event schemas, canonical SHA-256 payload digests, offline receipt verification, MCP tool schemas) ship language-agnostic JSON conformance fixtures verified across runtimes in CI.
- **Verification:** Run `pnpm verify` (build, typecheck, lint, tests, and package checks) — and `cargo test` / `cargo deny check` in Rust workspaces — locally before opening a pull request.
- **Clean-Room Hygiene & Supply Chain:** Never commit secrets, personal paths, private registry URLs, internal hostnames, or proprietary third-party fixtures. Pin GitHub Actions to full commit SHAs with `persist-credentials: false`.

## Pull Request Guidelines

- Keep PRs focused on one logical change with tests covering new behavior or bug fixes.
- Follow the repository's existing formatting, type-checking, and zero-warning lint gates.
- Reference related issues and clearly note any breaking changes or migration steps.
