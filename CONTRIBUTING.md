# Contributing to Archway

Thank you for contributing to Archway's open-source packages and repositories.

## License & Developer Certificate of Origin (DCO)

All public Archway repositories are licensed under **Apache-2.0**. Contributions are accepted under Apache-2.0 Section 5 without a separate CLA. Please sign off commits with the Developer Certificate of Origin:

```bash
git commit -s -m "feat: concise description"
```

## Development Baseline

- **Runtime:** Node.js `>=22.6` (CI validates Node 24 and Node 26) and `pnpm >=10`.
- **Verification:** Run `pnpm verify` (build, typecheck, lint, tests, and package checks) locally before opening a pull request.
- **Clean-Room Hygiene:** Never commit secrets, personal paths, private registry URLs, or proprietary third-party fixtures.

## Pull Request Guidelines

- Keep PRs focused on one logical change with tests covering new behavior or bug fixes.
- Follow the repository's existing formatting, type-checking, and zero-warning lint gates.
- Reference related issues and clearly note any breaking changes or migration steps.
