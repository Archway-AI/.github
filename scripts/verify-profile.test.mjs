import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  verifyCatalog,
  verifyCrmDrift,
  verifyLinksAndHygiene,
  verifyProfileAgainstCatalog,
} from "./verify-profile.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const liveCatalog = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "catalog.json"), "utf8"));
const liveProfileMd = fs.readFileSync(path.join(REPO_ROOT, "profile", "README.md"), "utf8");
const liveDemoMd = fs.readFileSync(path.join(REPO_ROOT, "demos", "growth-os-order-flow", "README.md"), "utf8");
const { repoByName } = verifyCatalog(liveCatalog);
const crmRepo = repoByName.get("archway-crm");

function injectIntoCrmRow(profileMd, snippet) {
  const marker = "see [`docs/database.md`](https://github.com/Archway-AI/archway-crm/blob/main/docs/database.md)";
  assert.ok(profileMd.includes(marker), "expected CRM row marker in live profile/README.md");
  return profileMd.replace(marker, `${snippet}; ${marker}`);
}

test("live catalog.json and profile/README.md pass full verification with 8 verified Codespaces repos", () => {
  const catalogErrors = [];
  const state = verifyCatalog(liveCatalog, catalogErrors);
  assert.deepEqual(catalogErrors, []);

  const hygieneErrors = verifyLinksAndHygiene(path.join(REPO_ROOT, "profile", "README.md"), liveProfileMd);
  assert.deepEqual(hygieneErrors, []);

  const profileErrors = verifyProfileAgainstCatalog(liveProfileMd, liveDemoMd, liveCatalog, state.repoByName);
  assert.deepEqual(profileErrors, []);

  const codespacesRepos = liveCatalog.publicRepositories
    .filter((repo) => typeof repo.codespacesUrl === "string")
    .map((repo) => repo.name)
    .sort();
  assert.deepEqual(codespacesRepos, [
    "archway-action-ledger",
    "archway-commerce",
    "archway-connections",
    "archway-convert",
    "archway-crm",
    "archway-data",
    "archway-flows",
    "archway-kb",
  ]);
});

test("rejects all five Astra 6.3 Round-8 CRM drift strings in profile/README.md", () => {
  const round8Cases = [
    { input: "103 forced RLS tables", expectedError: /numeric CRM table count/i },
    { input: "103 forced-RLS tables", expectedError: /numeric CRM table count/i },
    { input: "103 forced-RLS tenant tables", expectedError: /numeric CRM table count/i },
    { input: "38 migrations", expectedError: /numeric CRM migration count/i },
    { input: "38 SQL migrations", expectedError: /numeric CRM migration count/i },
  ];

  for (const { input, expectedError } of round8Cases) {
    const mutated = injectIntoCrmRow(liveProfileMd, input);
    const errors = verifyProfileAgainstCatalog(mutated, liveDemoMd, liveCatalog, repoByName);
    assert.ok(
      errors.some((err) => expectedError.test(err)),
      `expected "${input}" to fail with ${expectedError}, got: ${JSON.stringify(errors)}`,
    );
  }
});

test("rejects volatile CRM main table, migration, range, and MCP tool counts including backticks and section bodies", () => {
  const volatileCases = [
    { input: "111 forced-RLS tables", expectedError: /numeric CRM table count/i },
    { input: "111 forced PostgreSQL 18 RLS tables", expectedError: /numeric CRM table count/i },
    { input: "111 forced PG 18 RLS tenant tables", expectedError: /numeric CRM table count/i },
    { input: "`103` forced-RLS tenant tables", expectedError: /numeric CRM table count/i },
    { input: "104 public tables", expectedError: /numeric CRM table count/i },
    { input: "104 total public tables", expectedError: /numeric CRM table count/i },
    { input: "111 tables", expectedError: /numeric CRM table count/i },
    { input: "41 SQL migrations", expectedError: /numeric CRM migration count/i },
    { input: "`38` SQL migrations", expectedError: /numeric CRM migration count/i },
    { input: "41 database migrations", expectedError: /numeric CRM migration count/i },
    { input: "PostgreSQL 18 and 41 migrations", expectedError: /numeric CRM migration count/i },
    { input: "0001..0041", expectedError: /CRM migration range/i },
    { input: "migrations `0001` through `0038`", expectedError: /CRM migration range/i },
    { input: "104 MCP tools", expectedError: /numeric CRM MCP tool count/i },
    { input: "94-tool MCP 2025-06-18 server", expectedError: /numeric CRM MCP tool count/i },
    { input: "Governed MCP (104 tools)", expectedError: /numeric CRM MCP tool count/i },
    { input: "MCP server with 104 tools", expectedError: /numeric CRM MCP tool count/i },
    { input: "MCP 2025-06-18 server with 104 tools", expectedError: /numeric CRM MCP tool count/i },
    { input: "MCP 104 tools", expectedError: /numeric CRM MCP tool count/i },
  ];

  for (const { input, expectedError } of volatileCases) {
    const mutated = injectIntoCrmRow(liveProfileMd, input);
    const errors = verifyCrmDrift(mutated, crmRepo);
    assert.ok(
      errors.some((err) => expectedError.test(err)),
      `expected "${input}" to fail with ${expectedError}, got: ${JSON.stringify(errors)}`,
    );
  }

  const sectionMutation = liveProfileMd.replace(
    "#### Archway CRM\n",
    "#### Archway CRM\n\n~~~bash\n# Seed stack inside tilde fence\n~~~\n\n##### 111 forced-RLS tables across 41 SQL migrations\n",
  );
  assert.notEqual(sectionMutation, liveProfileMd);
  const sectionErrors = verifyCrmDrift(sectionMutation, crmRepo);
  assert.ok(sectionErrors.some((err) => /numeric CRM table count/i.test(err)));
  assert.ok(sectionErrors.some((err) => /numeric CRM migration count/i.test(err)));
});

test("rejects Astra 6.3 Round-9 Markdown-formatted CRM drift strings and inline formatting variants", () => {
  const round9Cases = [
    { input: "**103** forced-RLS tenant tables", expectedError: /numeric CRM table count/i },
    { input: "**38** SQL migrations", expectedError: /numeric CRM migration count/i },
    { input: "**104** MCP tools", expectedError: /numeric CRM MCP tool count/i },
    { input: "*103* forced-RLS tables", expectedError: /numeric CRM table count/i },
    { input: "_38_ SQL migrations", expectedError: /numeric CRM migration count/i },
    { input: "**`104`** MCP tools", expectedError: /numeric CRM MCP tool count/i },
    { input: "__103__ forced-RLS tenant tables", expectedError: /numeric CRM table count/i },
    { input: "_103_ forced-RLS tables", expectedError: /numeric CRM table count/i },
    { input: "`103` forced-RLS tenant tables", expectedError: /numeric CRM table count/i },
    { input: "103 **forced-RLS** tenant tables", expectedError: /numeric CRM table count/i },
    { input: "~~103~~ forced-RLS tables", expectedError: /numeric CRM table count/i },
    { input: "<strong>103</strong> forced-RLS tables", expectedError: /numeric CRM table count/i },
    {
      input: "[**103**](https://github.com/Archway-AI/archway-crm/blob/main/docs/database.md) forced-RLS tenant tables",
      expectedError: /numeric CRM table count/i,
    },
    {
      input: "[**103**](https://example.com/schema_(current)) forced-RLS tenant tables",
      expectedError: /numeric CRM table count/i,
    },
    {
      input: '[**38**](https://example.com/db_(v2_(main)) "migrations (current)") SQL migrations',
      expectedError: /numeric CRM migration count/i,
    },
    {
      input: "[**104**](<https://example.com/mcp_(2025)>) MCP tools",
      expectedError: /numeric CRM MCP tool count/i,
    },
    {
      input: '[**103**]( "schema)") forced-RLS tenant tables',
      expectedError: /numeric CRM table count/i,
    },
    {
      input: '103<br class="count"> forced-RLS tables',
      expectedError: /numeric CRM table count/i,
    },
    {
      input: '103<strong title="a > b"> forced-RLS</strong> tables',
      expectedError: /numeric CRM table count/i,
    },
    {
      input: "103<!-- note --> forced-RLS tables",
      expectedError: /numeric CRM table count/i,
    },
    {
      input: "[schema][38 SQL migrations]",
      expectedError: /numeric CRM migration count/i,
    },
    {
      input: "[schema][**103** forced-RLS tenant tables]",
      expectedError: /numeric CRM table count/i,
    },
    {
      input: "[schema][**104** MCP tools]",
      expectedError: /numeric CRM MCP tool count/i,
    },
    { input: "__38__ SQL migrations", expectedError: /numeric CRM migration count/i },
    { input: "*38* migrations", expectedError: /numeric CRM migration count/i },
    { input: "**`38`** SQL migrations", expectedError: /numeric CRM migration count/i },
    { input: "38 _SQL_ migrations", expectedError: /numeric CRM migration count/i },
    { input: "**0001**..**0038**", expectedError: /CRM migration range/i },
    { input: "migrations _0001_ through _0038_", expectedError: /CRM migration range/i },
    { input: "`_104_` MCP tools", expectedError: /numeric CRM MCP tool count/i },
    { input: "__104__ MCP tools", expectedError: /numeric CRM MCP tool count/i },
    { input: "*104* MCP tools", expectedError: /numeric CRM MCP tool count/i },
    { input: "_104_ MCP tools", expectedError: /numeric CRM MCP tool count/i },
    { input: "**94**-tool MCP 2025-06-18 server", expectedError: /numeric CRM MCP tool count/i },
    { input: "_94_-tool MCP 2025-06-18 server", expectedError: /numeric CRM MCP tool count/i },
    { input: "Governed MCP (**104** tools)", expectedError: /numeric CRM MCP tool count/i },
    { input: "MCP server with _104_ tools", expectedError: /numeric CRM MCP tool count/i },
    { input: "**104** **MCP** _tools_", expectedError: /numeric CRM MCP tool count/i },
  ];

  for (const { input, expectedError } of round9Cases) {
    const mutated = injectIntoCrmRow(liveProfileMd, input);
    const errors = verifyProfileAgainstCatalog(mutated, liveDemoMd, liveCatalog, repoByName);
    assert.ok(
      errors.some((err) => expectedError.test(err)),
      `expected "${input}" to fail with ${expectedError}, got: ${JSON.stringify(errors)}`,
    );
  }

  const formattedKeyRow = [
    "https://github.com/Archway-AI/archway-crm/releases/tag/v2.6.1",
    "https://github.com/Archway-AI/archway-crm/blob/main/docs/database.md",
    "| **[`archway-crm`](https://github.com/Archway-AI/archway-crm)** | **103** forced-RLS tenant tables, **38** SQL migrations, and **104** MCP tools |",
  ].join("\n");
  const keyRowErrors = verifyCrmDrift(formattedKeyRow, crmRepo);
  assert.ok(keyRowErrors.some((err) => /numeric CRM table count/i.test(err)));
  assert.ok(keyRowErrors.some((err) => /numeric CRM migration count/i.test(err)));
  assert.ok(keyRowErrors.some((err) => /numeric CRM MCP tool count/i.test(err)));

  const shortcutRefProfile = `${injectIntoCrmRow(liveProfileMd, "[**103**] forced-RLS tenant tables, [**38**][] SQL migrations, and [**104**][crm-mcp] MCP tools")}\n\n[**103**]: https://github.com/Archway-AI/archway-crm/blob/main/docs/database.md\n[**38**]: https://github.com/Archway-AI/archway-crm/blob/main/docs/database.md\n[crm-mcp]: https://github.com/Archway-AI/archway-crm/blob/main/docs/COMPATIBILITY.md\n`;
  const shortcutRefErrors = verifyProfileAgainstCatalog(shortcutRefProfile, liveDemoMd, liveCatalog, repoByName);
  assert.ok(
    shortcutRefErrors.some((err) => /numeric CRM table count/i.test(err)),
    `expected shortcut ref table count failure, got: ${JSON.stringify(shortcutRefErrors)}`,
  );
  assert.ok(
    shortcutRefErrors.some((err) => /numeric CRM migration count/i.test(err)),
    `expected shortcut ref migration count failure, got: ${JSON.stringify(shortcutRefErrors)}`,
  );
  assert.ok(
    shortcutRefErrors.some((err) => /numeric CRM MCP tool count/i.test(err)),
    `expected shortcut ref MCP tool count failure, got: ${JSON.stringify(shortcutRefErrors)}`,
  );

  const shortcutKeyRow = [
    "https://github.com/Archway-AI/archway-crm/releases/tag/v2.6.1",
    "https://github.com/Archway-AI/archway-crm/blob/main/docs/database.md",
    "| [archway-crm] | [**103**](https://example.com/schema_(current)) forced-RLS tenant tables |",
    "",
    "[archway-crm]: https://github.com/Archway-AI/archway-crm",
  ].join("\n");
  const shortcutKeyRowErrors = verifyCrmDrift(shortcutKeyRow, crmRepo);
  assert.ok(
    shortcutKeyRowErrors.some((err) => /numeric CRM table count/i.test(err)),
    `expected shortcut key row failure, got: ${JSON.stringify(shortcutKeyRowErrors)}`,
  );

  const malformedDefSnippet = [
    "https://github.com/Archway-AI/archway-crm/releases/tag/v2.6.1",
    "https://github.com/Archway-AI/archway-crm/blob/main/docs/database.md",
    "Archway CRM [schema][38 SQL migrations] and [tables][103 forced-RLS tables]",
    "",
    "[38 SQL migrations]: invalid destination with spaces",
    "",
    '[103 forced-RLS tables]: https://example.com "title" trailing',
  ].join("\n");
  const malformedDefErrors = verifyCrmDrift(malformedDefSnippet, crmRepo);
  assert.ok(
    malformedDefErrors.some((err) => /numeric CRM migration count/i.test(err)),
    `expected malformed ref definition migration failure, got: ${JSON.stringify(malformedDefErrors)}`,
  );
  assert.ok(
    malformedDefErrors.some((err) => /numeric CRM table count/i.test(err)),
    `expected malformed ref definition table failure, got: ${JSON.stringify(malformedDefErrors)}`,
  );

  const interruptedParagraphDef = [
    "https://github.com/Archway-AI/archway-crm/releases/tag/v2.6.1",
    "https://github.com/Archway-AI/archway-crm/blob/main/docs/database.md",
    "Archway CRM [schema][38 SQL migrations]",
    "[38 SQL migrations]: https://example.com/database.md",
  ].join("\n");
  const interruptedErrors = verifyCrmDrift(interruptedParagraphDef, crmRepo);
  assert.ok(
    interruptedErrors.some((err) => /numeric CRM migration count/i.test(err)),
    `expected paragraph-interrupted ref definition to remain unresolved, got: ${JSON.stringify(interruptedErrors)}`,
  );
});

test("allows legitimate non-volatile CRM wording, sibling non-CRM cells, and static non-CRM engine counts", () => {
  const cleanSnippet = [
    "| [<img src=\"https://example.com/crm.png\" />](https://github.com/Archway-AI/archway-crm)<br />[**Archway CRM**](https://github.com/Archway-AI/archway-crm) (`v2.6.1`) with **PostgreSQL 18** forced RLS ([docs](https://github.com/Archway-AI/archway-crm/blob/main/docs/database.md)), PostgreSQL **18** migration guide, **Next.js 16**, _Astro 5_, `al_receipts`, and MCP **2025-06-18** tools ([release](https://github.com/Archway-AI/archway-crm/releases/tag/v2.6.1)). | [<img src=\"https://example.com/conn.png\" />](https://github.com/Archway-AI/archway-connections)<br />[**Archway Connections**](https://github.com/Archway-AI/archway-connections) with **82** forced PostgreSQL 18 RLS tables and **50** SQL migrations. |",
    "| [**Archway CRM**](https://github.com/Archway-AI/archway-crm) descriptive cell | [**Archway Connections**](https://github.com/Archway-AI/archway-connections) with **82** forced PostgreSQL 18 RLS tables and _50_ SQL migrations. |",
    "| [**Archway CRM**](https://github.com/Archway-AI/archway-crm) | [**Archway Connections**](https://github.com/Archway-AI/archway-connections) with __82__ forced RLS tables. |",
    "| [`archway-commerce`](https://github.com/Archway-AI/archway-commerce) | **231** forced RLS tables and **30** migrations. |",
    "Archway Connections includes migrations **0001**..**0050**.",
    "#### Archway CRM",
    "| [**Archway CRM**](https://github.com/Archway-AI/archway-crm) | [**Archway Connections**](https://github.com/Archway-AI/archway-connections) with **82** forced RLS tables. |",
    "| [`archway-connections`](https://github.com/Archway-AI/archway-connections) | **82** forced PostgreSQL 18 RLS tables and **50** SQL migrations. |",
  ].join("\n");

  const errors = verifyCrmDrift(cleanSnippet, crmRepo);
  assert.deepEqual(errors, []);
});

test("permits older Commerce beta version only in historical capture captions and rejects stale release references", () => {
  const staleMarker = "for `v0.1.0-beta.13`, `./scripts/quickstart.sh --prebuilt`";
  assert.ok(liveProfileMd.includes(staleMarker), "expected Commerce benchmark marker in live profile/README.md");
  const staleProfile = liveProfileMd.replace(staleMarker, "for `v0.1.0-beta.12`, `./scripts/quickstart.sh --prebuilt`");
  assert.notEqual(staleProfile, liveProfileMd);
  const staleErrors = verifyProfileAgainstCatalog(staleProfile, liveDemoMd, liveCatalog, repoByName);
  assert.ok(
    staleErrors.some((err) => /stale Archway Commerce beta tag v0\.1\.0-beta\.12/i.test(err)),
    `expected stale beta error, got: ${JSON.stringify(staleErrors)}`,
  );

  const captureMarker = "captured on `v0.1.0-beta.12`";
  assert.ok(liveProfileMd.includes(captureMarker), "expected GIF capture marker in live profile/README.md");
  const futureCapture = liveProfileMd.replace(captureMarker, "captured on `v0.1.0-beta.99`");
  assert.notEqual(futureCapture, liveProfileMd);
  const futureErrors = verifyProfileAgainstCatalog(futureCapture, liveDemoMd, liveCatalog, repoByName);
  assert.ok(
    futureErrors.some((err) => /stale Archway Commerce beta tag v0\.1\.0-beta\.99/i.test(err)),
    `expected future capture beta error, got: ${JSON.stringify(futureErrors)}`,
  );
});

test("enforces 1-to-1 Codespaces parity between catalog.json and profile/README.md", () => {
  const commerceCodespace = "https://codespaces.new/Archway-AI/archway-commerce?quickstart=1";
  assert.ok(liveProfileMd.includes(commerceCodespace));
  const missingCommerceCodespace = liveProfileMd.replace(
    commerceCodespace,
    "https://github.com/Archway-AI/archway-commerce",
  );
  assert.notEqual(missingCommerceCodespace, liveProfileMd);
  const missingErrors = verifyProfileAgainstCatalog(missingCommerceCodespace, liveDemoMd, liveCatalog, repoByName);
  assert.ok(
    missingErrors.some((err) => /missing verified 1-click Codespaces link.*archway-commerce/i.test(err)),
    `expected missing Codespaces link error, got: ${JSON.stringify(missingErrors)}`,
  );
});
