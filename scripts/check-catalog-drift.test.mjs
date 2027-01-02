import assert from "node:assert/strict";
import test from "node:test";

import {
  compareCatalogWithLive,
  formatDriftSummary,
  parseArgs,
  selectLatestGitHubRelease,
} from "./check-catalog-drift.mjs";

test("selectLatestGitHubRelease prefers stable /releases/latest and handles out-of-order prerelease lists", () => {
  assert.equal(
    selectLatestGitHubRelease({ tag_name: "v2.6.1", draft: false }, []),
    "v2.6.1",
  );

  // Mirrors real archway-commerce GitHub API ordering where v0.1.0-beta.8 appears before v0.1.0-beta.13
  const prereleases = [
    { id: 100, tag_name: "v0.1.0-beta.8", draft: false, prerelease: true, published_at: "2027-01-01T08:16:04Z" },
    { id: 105, tag_name: "v0.1.0-beta.13", draft: false, prerelease: true, published_at: "2027-01-01T22:11:07Z" },
    { id: 106, tag_name: "v0.1.0-beta.14", draft: true, prerelease: true, published_at: "2027-01-02T01:00:00Z" },
    { id: 104, tag_name: "v0.1.0-beta.12", draft: false, prerelease: true, published_at: "2027-01-01T14:33:01Z" },
  ];
  assert.equal(selectLatestGitHubRelease(null, prereleases), "v0.1.0-beta.13");
  assert.equal(selectLatestGitHubRelease(null, []), null);
  assert.equal(selectLatestGitHubRelease(null, [{ tag_name: "v0.0.1", draft: true }]), null);
});

test("compareCatalogWithLive reports zero drifts when matching and surfaces release, npm, and lookup errors", () => {
  const catalog = {
    publicRepositories: [
      { name: "archway-commerce", latestRelease: "v0.1.0-beta.13" },
      { name: ".github", latestRelease: null },
    ],
    npmPackages: [
      { name: "@archwayai/action-ledger", repository: "archway-action-ledger", version: "0.2.1" },
    ],
  };

  const clean = compareCatalogWithLive(
    catalog,
    { "archway-commerce": "v0.1.0-beta.13", ".github": null },
    { "@archwayai/action-ledger": "0.2.1" },
  );
  assert.equal(clean.ok, true);
  assert.equal(clean.repoDrifts.length, 0);
  assert.equal(clean.packageDrifts.length, 0);

  const drifted = compareCatalogWithLive(
    catalog,
    { "archway-commerce": "v0.1.0-beta.14", ".github": null },
    { "@archwayai/action-ledger": "0.2.2" },
    ["npm @archwayai/ui: HTTP 503"],
  );
  assert.equal(drifted.ok, false);
  assert.equal(drifted.repoDrifts.length, 1);
  assert.equal(drifted.repoDrifts[0].liveRelease, "v0.1.0-beta.14");
  assert.equal(drifted.packageDrifts.length, 1);
  assert.equal(drifted.packageDrifts[0].liveVersion, "0.2.2");
  assert.equal(drifted.errors.length, 1);

  const summary = formatDriftSummary(drifted, "2027-01-02T05:00:00.000Z");
  assert.match(summary, /v0\.1\.0-beta\.14/);
  assert.match(summary, /0\.2\.2/);
  assert.match(summary, /HTTP 503/);
});

test("parseArgs validates flags cleanly", () => {
  const opts = parseArgs(["--json", "--warn-only", "--summary-file", "/tmp/summary.md"]);
  assert.equal(opts.json, true);
  assert.equal(opts.warnOnly, true);
  assert.equal(opts.summaryFile, "/tmp/summary.md");
  assert.throws(() => parseArgs(["--bad-flag"]), /Unsupported flag/);
  assert.throws(() => parseArgs(["--summary-file"]), /Missing value/);
});
