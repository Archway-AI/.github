#!/usr/bin/env node
/**
 * Read-only structural drift guard for catalog.json.
 *
 * Compares catalog.json npm package versions against live registry.npmjs.org
 * and public repository release tags against the live GitHub Releases API.
 * Prints a clean diff summary without mutating any repository files.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CATALOG_PATH = path.resolve(__dirname, "..", "catalog.json");

export function parseArgs(argv) {
  const opts = {
    catalogPath: DEFAULT_CATALOG_PATH,
    summaryFile: null,
    json: false,
    warnOnly: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--warn-only") {
      opts.warnOnly = true;
    } else if (arg === "--catalog" || arg === "--summary-file") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        throw new Error(`Missing value for ${arg}`);
      }
      if (arg === "--catalog") opts.catalogPath = path.resolve(next);
      else opts.summaryFile = next;
      i += 1;
    } else {
      throw new Error(`Unsupported flag: ${arg}`);
    }
  }
  return opts;
}

export function selectLatestGitHubRelease(latestRelease, allReleases = []) {
  if (
    latestRelease &&
    typeof latestRelease === "object" &&
    !latestRelease.draft &&
    typeof latestRelease.tag_name === "string" &&
    latestRelease.tag_name.length > 0
  ) {
    return latestRelease.tag_name;
  }

  if (!Array.isArray(allReleases) || allReleases.length === 0) {
    return null;
  }

  const published = allReleases.filter(
    (r) => r && typeof r === "object" && !r.draft && typeof r.tag_name === "string" && r.tag_name.length > 0,
  );
  if (published.length === 0) {
    return null;
  }

  const timestampOf = (rel) => {
    const raw = rel.published_at || rel.created_at || "";
    const parsed = Date.parse(raw);
    return Number.isNaN(parsed) ? 0 : parsed;
  };

  published.sort((a, b) => {
    const dt = timestampOf(b) - timestampOf(a);
    if (dt !== 0) return dt;
    return (Number(b.id) || 0) - (Number(a.id) || 0);
  });

  return published[0].tag_name;
}

export function compareCatalogWithLive(catalog, liveRepoReleases, liveNpmVersions, lookupErrors = []) {
  const repoDrifts = [];
  const packageDrifts = [];

  for (const repo of catalog.publicRepositories ?? []) {
    if (!Object.prototype.hasOwnProperty.call(liveRepoReleases, repo.name)) continue;
    const expected = repo.latestRelease ?? null;
    const live = liveRepoReleases[repo.name] ?? null;
    if (live !== expected) {
      repoDrifts.push({
        repository: repo.name,
        catalogRelease: expected,
        liveRelease: live,
      });
    }
  }

  for (const pkg of catalog.npmPackages ?? []) {
    if (!Object.prototype.hasOwnProperty.call(liveNpmVersions, pkg.name)) continue;
    const expected = pkg.version;
    const live = liveNpmVersions[pkg.name];
    if (live !== expected) {
      packageDrifts.push({
        package: pkg.name,
        repository: pkg.repository,
        catalogVersion: expected,
        liveVersion: live,
      });
    }
  }

  return {
    ok: repoDrifts.length === 0 && packageDrifts.length === 0 && lookupErrors.length === 0,
    checkedRepositories: (catalog.publicRepositories ?? []).length,
    checkedPackages: (catalog.npmPackages ?? []).length,
    repoDrifts,
    packageDrifts,
    errors: lookupErrors,
  };
}

export function formatDriftSummary(report, checkedAtUtc) {
  const lines = [
    "## Catalog Drift Check",
    "",
    `- Checked at: \`${checkedAtUtc}\``,
    `- Public repositories checked: \`${report.checkedRepositories}\``,
    `- npm packages checked: \`${report.checkedPackages}\``,
    `- Status: **${report.ok ? "IN SYNC (0 drifts)" : "DRIFT OR LOOKUP ERRORS DETECTED"}**`,
    "",
  ];

  if (report.repoDrifts.length > 0) {
    lines.push("### GitHub Release Drifts", "", "| Repository | `catalog.json` | Live GitHub Release |", "|---|---|---|");
    for (const d of report.repoDrifts) {
      lines.push(`| \`${d.repository}\` | \`${d.catalogRelease ?? "null"}\` | \`${d.liveRelease ?? "null"}\` |`);
    }
    lines.push("");
  }

  if (report.packageDrifts.length > 0) {
    lines.push("### npm Package Version Drifts", "", "| Package | Repository | `catalog.json` | Live `registry.npmjs.org` |", "|---|---|---|---|");
    for (const d of report.packageDrifts) {
      lines.push(`| \`${d.package}\` | \`${d.repository}\` | \`${d.catalogVersion}\` | \`${d.liveVersion}\` |`);
    }
    lines.push("");
  }

  if (report.errors.length > 0) {
    lines.push("### Lookup Errors", "");
    for (const err of report.errors) {
      lines.push(`- ${err}`);
    }
    lines.push("");
  }

  if (report.ok) {
    lines.push("All cataloged GitHub releases and `@archwayai/*` npm versions match live registries.");
  }

  return `${lines.join("\n")}\n`;
}

async function fetchJsonWithTimeout(url, headers = {}, timeoutMs = 15_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, ok: res.ok, json, text };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLiveRepoRelease(org, repoName, token) {
  const headers = {
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    "user-agent": "archway-catalog-drift-check",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };

  const latestRes = await fetchJsonWithTimeout(
    `https://api.github.com/repos/${encodeURIComponent(org)}/${encodeURIComponent(repoName)}/releases/latest`,
    headers,
  );
  if (latestRes.status === 200 && latestRes.json) {
    return selectLatestGitHubRelease(latestRes.json, []);
  }
  if (latestRes.status !== 404) {
    throw new Error(`GitHub releases/latest for ${org}/${repoName} returned HTTP ${latestRes.status}`);
  }

  const allRes = await fetchJsonWithTimeout(
    `https://api.github.com/repos/${encodeURIComponent(org)}/${encodeURIComponent(repoName)}/releases?per_page=100`,
    headers,
  );
  if (!allRes.ok || !Array.isArray(allRes.json)) {
    throw new Error(`GitHub releases list for ${org}/${repoName} returned HTTP ${allRes.status}`);
  }
  return selectLatestGitHubRelease(null, allRes.json);
}

async function fetchLiveNpmVersion(pkgName) {
  const res = await fetchJsonWithTimeout(
    `https://registry.npmjs.org/${pkgName}/latest`,
    { accept: "application/json", "user-agent": "archway-catalog-drift-check" },
  );
  if (!res.ok || !res.json || typeof res.json.version !== "string") {
    throw new Error(`npm registry lookup for ${pkgName} returned HTTP ${res.status}`);
  }
  return res.json.version;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }

  if (opts.help) {
    console.log(
      "Usage: node scripts/check-catalog-drift.mjs [--catalog <path>] [--summary-file <path>] [--json] [--warn-only]",
    );
    process.exit(0);
  }

  const catalog = JSON.parse(fs.readFileSync(opts.catalogPath, "utf8"));
  const org = catalog.organization || "Archway-AI";
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";

  const liveRepoReleases = {};
  const liveNpmVersions = {};
  const errors = [];

  await Promise.all(
    (catalog.publicRepositories ?? []).map(async (repo) => {
      try {
        liveRepoReleases[repo.name] = await fetchLiveRepoRelease(org, repo.name, token);
      } catch (err) {
        errors.push(`GitHub ${org}/${repo.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }),
  );

  await Promise.all(
    (catalog.npmPackages ?? []).map(async (pkg) => {
      try {
        liveNpmVersions[pkg.name] = await fetchLiveNpmVersion(pkg.name);
      } catch (err) {
        errors.push(`npm ${pkg.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }),
  );

  const checkedAtUtc = new Date().toISOString();
  const report = compareCatalogWithLive(catalog, liveRepoReleases, liveNpmVersions, errors);
  const summaryMd = formatDriftSummary(report, checkedAtUtc);

  if (opts.summaryFile) {
    fs.appendFileSync(opts.summaryFile, summaryMd, "utf8");
  }

  if (opts.json) {
    process.stdout.write(`${JSON.stringify({ checkedAtUtc, ...report }, null, 2)}\n`);
  } else {
    process.stdout.write(summaryMd);
  }

  if (!report.ok && !(opts.warnOnly && report.errors.length === 0)) {
    process.exit(1);
  }
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main().catch((err) => {
    console.error("FATAL:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
