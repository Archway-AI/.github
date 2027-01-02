#!/usr/bin/env node
/**
 * Fail-closed verifier for catalog.json, profile/README.md,
 * demos/growth-os-order-flow/README.md, and demos/growth-os-live/README.md.
 * Zero external dependencies. Requires Node 24+.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const CATALOG_PATH = path.join(REPO_ROOT, "catalog.json");
const PROFILE_README_PATH = path.join(REPO_ROOT, "profile", "README.md");
const DEMO_README_PATH = path.join(REPO_ROOT, "demos", "growth-os-order-flow", "README.md");
const DEMO_SCRIPT_PATH = path.join(REPO_ROOT, "demos", "growth-os-order-flow", "demo.mjs");
const LIVE_DEMO_README_PATH = path.join(REPO_ROOT, "demos", "growth-os-live", "README.md");
const LIVE_DEMO_SCRIPT_PATH = path.join(REPO_ROOT, "demos", "growth-os-live", "run.mjs");

const FORBIDDEN_PATTERNS = [
  { label: "em dash", re: /\u2014/g },
  { label: "en dash", re: /\u2013/g },
  { label: "unquoted angle-bracket cmk placeholder", re: /<cmk_/g },
  { label: "local macOS path", re: /\/Users\/[A-Za-z0-9._-]+/g },
  { label: "local Linux home path", re: /\/home\/[A-Za-z0-9._-]+/g },
  { label: "file URI", re: /file:\/\//gi },
  { label: "Windows user path", re: /C:\\Users\\[A-Za-z0-9._-]+/g },
  { label: "Tailscale hostname", re: /[A-Za-z0-9-]+\.ts\.net\b/gi },
  { label: "internal workbench hostname", re: /\baai-workbench-[A-Za-z0-9-]+\b/gi },
  { label: "internal host alias", re: /\bmac-mini-m\d+\b/gi },
  { label: "internal ticket key", re: /\b(?:ARC|MAR)-\d+\b/g },
  { label: "GitHub token prefix", re: /\bgh[pousr]_[A-Za-z0-9]{10,}\b/g },
  { label: "live Stripe key prefix", re: /\bsk_live_[A-Za-z0-9]{10,}\b/g },
  { label: "Slack token prefix", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { label: "unfinished placeholder", re: /\b(?:TODO|FIXME|TBD)\b/g },
];

function readUtf8(filePath, fail) {
  if (!fs.existsSync(filePath)) {
    fail(`Missing required file: ${path.relative(REPO_ROOT, filePath)}`);
    return null;
  }
  return fs.readFileSync(filePath, "utf8");
}

export function verifyCatalog(catalog, errors = []) {
  const fail = (msg) => errors.push(msg);
  if (!catalog || typeof catalog !== "object") {
    fail("catalog.json must be a JSON object");
    return { repoByName: new Map(), portOwners: new Map(), errors };
  }
  if (catalog.organization !== "Archway-AI") {
    fail(`catalog.json organization must be "Archway-AI", got ${JSON.stringify(catalog.organization)}`);
  }

  const repos = catalog.publicRepositories;
  if (!Array.isArray(repos) || repos.length === 0) {
    fail("catalog.json publicRepositories must be a non-empty array");
    return { repoByName: new Map(), portOwners: new Map(), errors };
  }

  const repoByName = new Map();
  const portOwners = new Map();

  for (const repo of repos) {
    if (!repo || typeof repo.name !== "string" || repo.name.length === 0) {
      fail("catalog.json contains a repository entry with a missing name");
      continue;
    }
    if (repoByName.has(repo.name)) {
      fail(`catalog.json contains duplicate repository entry: ${repo.name}`);
      continue;
    }
    repoByName.set(repo.name, repo);

    if (repo.visibility !== "public") {
      fail(`catalog.json repository ${repo.name} must have visibility "public"`);
    }
    if (typeof repo.license !== "string" || repo.license.length === 0) {
      fail(`catalog.json repository ${repo.name} must specify an SPDX license`);
    }
    const expectedUrl = `https://github.com/Archway-AI/${repo.name}`;
    if (repo.url !== expectedUrl) {
      fail(`catalog.json repository ${repo.name} url must be ${expectedUrl}, got ${repo.url}`);
    }
    if (repo.codespacesUrl !== undefined) {
      const expectedCodespacesUrl = `https://codespaces.new/Archway-AI/${repo.name}?quickstart=1`;
      if (repo.codespacesUrl !== expectedCodespacesUrl) {
        fail(
          `catalog.json repository ${repo.name} codespacesUrl must be ${expectedCodespacesUrl}, got ${repo.codespacesUrl}`,
        );
      }
    }
    if (!Array.isArray(repo.ports)) {
      fail(`catalog.json repository ${repo.name} ports must be an array`);
      continue;
    }
    for (const entry of repo.ports) {
      if (!Number.isInteger(entry.port) || entry.port < 1 || entry.port > 65535) {
        fail(`catalog.json repository ${repo.name} service ${entry.service} has invalid port ${entry.port}`);
        continue;
      }
      const owner = `${repo.name}:${entry.service}`;
      if (portOwners.has(entry.port)) {
        fail(`Host port collision on ${entry.port}: ${portOwners.get(entry.port)} conflicts with ${owner}`);
      } else {
        portOwners.set(entry.port, owner);
      }
    }
  }

  const growthOsRepos = repos.filter((r) => r.category === "growth-os");
  if (growthOsRepos.length !== 13) {
    fail(`catalog.json must list 13 core growth-os repositories, found ${growthOsRepos.length}`);
  }
  for (const requiredExtra of ["archway-connections-swift", "context-relay", ".github"]) {
    if (!repoByName.has(requiredExtra)) {
      fail(`catalog.json publicRepositories is missing ${requiredExtra}`);
    }
  }

  if (!Array.isArray(catalog.privateCompanions) || catalog.privateCompanions.length < 6) {
    fail("catalog.json privateCompanions must list the private Cloud and Enterprise companions");
  } else {
    for (const companion of catalog.privateCompanions) {
      if (companion.visibility !== "private") {
        fail(`catalog.json privateCompanions entry ${companion.name} must have visibility "private"`);
      }
    }
  }

  const packages = catalog.npmPackages;
  if (!Array.isArray(packages) || packages.length !== 34) {
    fail(`catalog.json npmPackages must list exactly 34 packages, found ${Array.isArray(packages) ? packages.length : "non-array"}`);
    return { repoByName, portOwners, errors };
  }

  const seenPackages = new Set();
  for (const pkg of packages) {
    if (typeof pkg.name !== "string" || !pkg.name.startsWith("@archwayai/")) {
      fail(`catalog.json npmPackages contains invalid package name: ${pkg.name}`);
      continue;
    }
    if (seenPackages.has(pkg.name)) {
      fail(`catalog.json npmPackages contains duplicate package: ${pkg.name}`);
      continue;
    }
    seenPackages.add(pkg.name);

    if (!repoByName.has(pkg.repository)) {
      fail(`catalog.json package ${pkg.name} references unknown repository ${pkg.repository}`);
    }
    if (typeof pkg.version !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.version)) {
      fail(`catalog.json package ${pkg.name} has invalid semver version ${pkg.version}`);
    }
    const expectedRegistryUrl = `https://www.npmjs.com/package/${pkg.name}`;
    if (pkg.registryUrl !== expectedRegistryUrl) {
      fail(`catalog.json package ${pkg.name} registryUrl must be ${expectedRegistryUrl}`);
    }
  }

  return { repoByName, portOwners, errors };
}

function extractMarkdownLinks(markdown) {
  const links = [];
  const mdLinkRe = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let match;
  while ((match = mdLinkRe.exec(markdown)) !== null) {
    links.push(match[1]);
  }
  const htmlHrefRe = /\b(?:href|src)="([^"]+)"/g;
  while ((match = htmlHrefRe.exec(markdown)) !== null) {
    links.push(match[1]);
  }
  return links;
}

export function verifyLinksAndHygiene(filePath, content, errors = []) {
  const fail = (msg) => errors.push(msg);
  const relFile = path.relative(REPO_ROOT, filePath);
  for (const rule of FORBIDDEN_PATTERNS) {
    const matches = content.match(rule.re);
    if (matches && matches.length > 0) {
      fail(`${relFile}: contains forbidden ${rule.label} (${JSON.stringify(matches[0])})`);
    }
  }

  const baseDir = path.dirname(filePath);
  const selfRepoPrefix = /^https:\/\/github\.com\/Archway-AI\/\.github\/(?:blob|tree)\/main\/([^#?]+)/;
  for (const rawTarget of extractMarkdownLinks(content)) {
    const target = rawTarget.trim();
    if (!target || target.startsWith("#") || target.startsWith("mailto:")) {
      continue;
    }

    const selfMatch = selfRepoPrefix.exec(target);
    if (selfMatch) {
      const repoRelPath = decodeURIComponent(selfMatch[1]);
      const absTarget = path.resolve(REPO_ROOT, repoRelPath);
      if (!absTarget.startsWith(REPO_ROOT) || !fs.existsSync(absTarget)) {
        fail(`${relFile}: self-repo GitHub link does not exist on disk: ${target}`);
      }
      continue;
    }

    if (/^https?:\/\//i.test(target)) {
      try {
        const parsed = new URL(target);
        if (!parsed.hostname) {
          fail(`${relFile}: malformed external URL: ${target}`);
        }
      } catch {
        fail(`${relFile}: malformed external URL: ${target}`);
      }
      continue;
    }

    const cleanRelative = target.split("#")[0].split("?")[0];
    if (!cleanRelative) {
      continue;
    }
    const resolved = path.resolve(baseDir, decodeURIComponent(cleanRelative));
    if (!resolved.startsWith(REPO_ROOT) || !fs.existsSync(resolved)) {
      fail(`${relFile}: broken relative path: ${target}`);
    }
  }
  return errors;
}

const CRM_TABLE_COUNT_RE =
  /\b(\d+)[\s-]+(?:forced[\s-]+(?:(?:postgresql|pg)[\s-]*18[\s-]+)?rls(?:[\s-]+(?:(?:postgresql|pg)[\s-]+18|[a-z][a-z0-9]*)){0,4}[\s-]+tables?|(?:(?:total|public|tenant|rls|schema|database)[\s-]+){0,2}tables?)\b/gi;
const CRM_MIGRATION_COUNT_RE = /\b(\d+)[\s-]+(?:[a-z][a-z0-9]*[\s-]+){0,2}migrations?\b/gi;
const CRM_MIGRATION_RANGE_RE = /\b0001\s*(?:\.\.|through|to|-)\s*00\d+\b/i;
const CRM_MCP_TOOL_COUNT_RE =
  /\b(\d+)(?:\/\d+)?[\s-]+(?:(?:[a-z]+[\s-]+){0,3}mcp(?:[\s-]+\d{4}-\d{2}-\d{2})?[\s-]+tools?|tools?[\s-]+mcp)\b|\bmcp\b[^\n.;|]{0,36}(?<!\d-)(?<!\.)\b(\d+)(?:\/\d+)?[\s-]+(?:[a-z]+[\s-]+){0,2}tools?\b/gi;

const OTHER_ARCHWAY_REPO_RE =
  /\barchway-(?!crm\b)[a-z0-9-]+\b|\bArchway (?!CRM\b)(?:Commerce|Flows|Data|KB|Connections|Growth Kit|Action Ledger|UI|Content|Pixel|Reviews|Convert)\b/i;

const EMPTY_REF_LABELS = new Set();

function normalizeRefLabel(label) {
  return label.trim().replace(/\s+/g, " ").toLowerCase();
}

function updateFenceState(trimmed, fence) {
  const fenceMatch = /^(`{3,}|~{3,})(.*)$/.exec(trimmed);
  if (!fenceMatch) return false;
  const marker = fenceMatch[1];
  const rest = fenceMatch[2].trim();
  if (fence.char === null) {
    if (marker[0] !== "`" || !rest.includes("`")) {
      fence.char = marker[0];
      fence.len = marker.length;
    }
  } else if (marker[0] === fence.char && marker.length >= fence.len && rest === "") {
    fence.char = null;
    fence.len = 0;
  }
  return true;
}

const HTML_ATTRS_SRC = `(?:[^>"']|"[^"]*"|'[^']*')*`;
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
const HTML_BR_RE = new RegExp(`<br(?=[\\s/>])${HTML_ATTRS_SRC}>`, "gi");
const HTML_IMG_RE = new RegExp(`<img(?=[\\s/>])${HTML_ATTRS_SRC}>`, "gi");
const HTML_INLINE_TAG_RE = new RegExp(
  `<\\/?(?:a|b|strong|i|em|code|span|s|del|ins|mark|u|small|sub|sup)(?=[\\s/>])${HTML_ATTRS_SRC}>`,
  "gi",
);

function isStandaloneLinkTitle(raw) {
  const s = raw.trim();
  if (s.length < 2) return false;
  const opener = s[0];
  const closer = opener === '"' ? '"' : opener === "'" ? "'" : opener === "(" ? ")" : null;
  if (!closer) return false;
  for (let i = 1; i < s.length; i += 1) {
    if (s[i] === "\\") {
      if (i + 1 >= s.length) return false;
      i += 1;
      continue;
    }
    if (opener === "(" && s[i] === "(") return false;
    if (s[i] === closer) return i === s.length - 1;
  }
  return false;
}

function parseLinkDefTarget(raw) {
  const s = raw.trim();
  if (s.length === 0) return { valid: false, hasTitle: false };
  let i = 0;

  if (s[0] === "<") {
    let closed = false;
    i = 1;
    while (i < s.length) {
      if (s[i] === "\\") {
        if (i + 1 >= s.length) return { valid: false, hasTitle: false };
        i += 2;
        continue;
      }
      if (s[i] === "<") return { valid: false, hasTitle: false };
      if (s[i] === ">") {
        closed = true;
        i += 1;
        break;
      }
      i += 1;
    }
    if (!closed) return { valid: false, hasTitle: false };
  } else {
    let parenDepth = 0;
    while (i < s.length && !/\s/.test(s[i])) {
      const code = s.charCodeAt(i);
      if (code < 0x20 || code === 0x7f) return { valid: false, hasTitle: false };
      if (s[i] === "\\") {
        if (i + 1 >= s.length) return { valid: false, hasTitle: false };
        i += 2;
        continue;
      }
      if (s[i] === "(") {
        parenDepth += 1;
      } else if (s[i] === ")") {
        parenDepth -= 1;
        if (parenDepth < 0) return { valid: false, hasTitle: false };
      }
      i += 1;
    }
    if (i === 0 || parenDepth !== 0) return { valid: false, hasTitle: false };
  }

  if (i === s.length) return { valid: true, hasTitle: false };
  if (!/\s/.test(s[i])) return { valid: false, hasTitle: false };
  return { valid: isStandaloneLinkTitle(s.slice(i)), hasTitle: true };
}

function extractLinkRefLabels(markdown) {
  const labels = new Set();
  const lines = markdown.split("\n");
  const fence = { char: null, len: 0 };
  let canStartLinkDef = true;
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (updateFenceState(trimmed, fence)) {
      canStartLinkDef = fence.char === null;
      continue;
    }
    if (fence.char !== null) continue;
    if (trimmed === "" || trimmed.startsWith("|") || /^(?:#{1,6}(?:\s|$)|[-*_]{3,}\s*$)/.test(trimmed)) {
      canStartLinkDef = true;
      continue;
    }
    if (canStartLinkDef) {
      const defMatch = /^ {0,3}\[((?:\\.|[^\[\]\\\n])+)\]:(.*)$/.exec(lines[i]);
      if (defMatch) {
        const normalizedLabel = normalizeRefLabel(defMatch[1]);
        const rest = defMatch[2].trim();
        let target = null;
        let targetLine = i;
        if (rest.length > 0) {
          target = parseLinkDefTarget(rest);
        } else if (i + 1 < lines.length) {
          const nextTrimmed = lines[i + 1].trim();
          if (!/^(?:`{3,}|~{3,}|#{1,6}(?:\s|$))/.test(nextTrimmed)) {
            target = parseLinkDefTarget(nextTrimmed);
            if (target.valid) targetLine = i + 1;
          }
        }
        if (normalizedLabel.length > 0 && target && target.valid) {
          labels.add(normalizedLabel);
          i = targetLine;
          if (!target.hasTitle && i + 1 < lines.length && isStandaloneLinkTitle(lines[i + 1])) {
            i += 1;
          }
          canStartLinkDef = true;
          continue;
        }
      }
    }
    canStartLinkDef = false;
  }
  return labels;
}

function isEscaped(text, index) {
  let backslashes = 0;
  for (let k = index - 1; k >= 0 && text[k] === "\\"; k -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function findClosingBackticks(text, startIndex, runLen) {
  for (let j = startIndex; j < text.length && text[j] !== "\n"; j += 1) {
    if (text[j] !== "`") continue;
    let run = 1;
    while (j + run < text.length && text[j + run] === "`") run += 1;
    if (run === runLen) return j + run - 1;
    j += run - 1;
  }
  return -1;
}

function findClosingBracket(text, openIndex) {
  let depth = 1;
  for (let j = openIndex + 1; j < text.length && text[j] !== "\n"; j += 1) {
    const ch = text[j];
    if (ch === "\\") {
      j += 1;
      continue;
    }
    if (ch === "`") {
      let run = 1;
      while (j + run < text.length && text[j + run] === "`") run += 1;
      const closeTick = findClosingBackticks(text, j + run, run);
      j = closeTick !== -1 ? closeTick : j + run - 1;
      continue;
    }
    if (ch === "[") {
      depth += 1;
    } else if (ch === "]") {
      depth -= 1;
      if (depth === 0) return j;
    }
  }
  return -1;
}

function findInlineLinkEnd(text, openParenIndex) {
  let depth = 1;
  let inAngle = false;
  let quote = null;
  let seenNonSpace = false;
  for (let j = openParenIndex + 1; j < text.length && text[j] !== "\n"; j += 1) {
    const ch = text[j];
    if (ch === "\\") {
      j += 1;
      seenNonSpace = true;
      continue;
    }
    if (quote !== null) {
      if (ch === quote) quote = null;
      continue;
    }
    if (inAngle) {
      if (ch === ">") inAngle = false;
      continue;
    }
    if (!seenNonSpace && /\s/.test(ch)) continue;
    if (!seenNonSpace && ch === "<") {
      inAngle = true;
      seenNonSpace = true;
      continue;
    }
    if (depth === 1 && (ch === '"' || ch === "'") && (j === openParenIndex + 1 || /\s/.test(text[j - 1]))) {
      quote = ch;
      seenNonSpace = true;
      continue;
    }
    seenNonSpace = true;
    if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return j;
    }
  }
  return -1;
}

function unwrapMarkdownLinks(text, definedRefLabels = EMPTY_REF_LABELS) {
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text[i] === "[" && !isEscaped(text, i) && (i === 0 || text[i - 1] !== "!" || isEscaped(text, i - 1))) {
      const labelEnd = findClosingBracket(text, i);
      if (labelEnd > i + 1) {
        const label = text.slice(i + 1, labelEnd);
        const next = labelEnd + 1;
        if (text[next] === "(") {
          const parenEnd = findInlineLinkEnd(text, next);
          if (parenEnd !== -1) {
            out += unwrapMarkdownLinks(label, definedRefLabels);
            i = parenEnd + 1;
            continue;
          }
        } else if (text[next] === "[") {
          const refEnd = findClosingBracket(text, next);
          if (refEnd !== -1) {
            const refRaw = text.slice(next + 1, refEnd);
            const lookupKey = normalizeRefLabel(refRaw.length === 0 ? label : refRaw);
            if (definedRefLabels.has(lookupKey)) {
              out += unwrapMarkdownLinks(label, definedRefLabels);
              i = refEnd + 1;
              continue;
            }
          }
          if (definedRefLabels.has(normalizeRefLabel(label))) {
            out += unwrapMarkdownLinks(label, definedRefLabels);
            i = labelEnd + 1;
            continue;
          }
        } else if (text[next] !== ":" && definedRefLabels.has(normalizeRefLabel(label))) {
          out += unwrapMarkdownLinks(label, definedRefLabels);
          i = labelEnd + 1;
          continue;
        }
      }
    }
    out += text[i];
    i += 1;
  }
  return out;
}

function normalizeCrmMarkdown(text, definedRefLabels = EMPTY_REF_LABELS) {
  let out = unwrapMarkdownLinks(text, definedRefLabels)
    .replace(HTML_COMMENT_RE, "")
    .replace(HTML_BR_RE, " ")
    .replace(HTML_IMG_RE, " ")
    .replace(HTML_INLINE_TAG_RE, "");

  let prev;
  do {
    prev = out;
    out = out
      .replace(/`/g, "")
      .replace(/~+/g, "")
      .replace(/\*/g, "")
      .replace(/(?<![A-Za-z0-9])_+(?=[^\s_])/g, "")
      .replace(/(?<=[^\s_])_+(?![A-Za-z0-9])/g, "");
  } while (out !== prev);

  return out;
}

function mentionsArchwayCrm(text, definedRefLabels = EMPTY_REF_LABELS) {
  return (
    /archway-crm|Archway CRM/i.test(text) ||
    /archway-crm|Archway CRM/i.test(normalizeCrmMarkdown(text, definedRefLabels))
  );
}

function isVersionOrProductPrefix(text, index) {
  const before = text.slice(Math.max(0, index - 24), index);
  return /\.$/.test(before) || /\d-$/.test(before) || /\b(?:postgresql|pg|next\.js|astro|node)[\s-]+$/i.test(before);
}

function isOtherRepoCell(cell, definedRefLabels = EMPTY_REF_LABELS) {
  const normalized = normalizeCrmMarkdown(cell, definedRefLabels);
  return (
    !/archway-crm|Archway CRM/i.test(cell) &&
    !/archway-crm|Archway CRM/i.test(normalized) &&
    (OTHER_ARCHWAY_REPO_RE.test(cell) || OTHER_ARCHWAY_REPO_RE.test(normalized))
  );
}

export function extractCrmSegments(profileMd, definedRefLabels = extractLinkRefLabels(profileMd)) {
  const crmSegments = [];
  let crmSectionLevel = null;
  const fence = { char: null, len: 0 };
  for (const line of profileMd.split("\n")) {
    const trimmed = line.trim();
    if (updateFenceState(trimmed, fence)) {
      if (crmSectionLevel !== null) crmSegments.push(line);
      continue;
    }
    const inFence = fence.char !== null;
    if (!inFence) {
      const headingMatch = /^(#{1,6})\s+/.exec(trimmed);
      if (headingMatch) {
        const level = headingMatch[1].length;
        if (mentionsArchwayCrm(trimmed, definedRefLabels)) {
          crmSectionLevel = crmSectionLevel === null ? level : Math.min(crmSectionLevel, level);
          crmSegments.push(line);
        } else if (crmSectionLevel !== null) {
          if (level <= crmSectionLevel) {
            crmSectionLevel = null;
          } else {
            crmSegments.push(line);
          }
        }
        continue;
      }
      if (/^---+$/.test(trimmed)) {
        crmSectionLevel = null;
        continue;
      }
    }
    const inCrmSection = crmSectionLevel !== null;
    const mentionsCrm = mentionsArchwayCrm(line, definedRefLabels);
    if (!inCrmSection && !mentionsCrm) continue;
    if (!inFence && trimmed.startsWith("|")) {
      const cells = line.split("|").map((c) => c.trim()).filter(Boolean);
      const isCrmKeyRow =
        cells.length >= 2 &&
        /^(?:archway-crm|Archway CRM)$/i.test(normalizeCrmMarkdown(cells[0], definedRefLabels).trim());
      if (inCrmSection && cells.length >= 2 && isOtherRepoCell(cells[0], definedRefLabels)) {
        for (const cell of cells) {
          if (mentionsArchwayCrm(cell, definedRefLabels)) crmSegments.push(cell);
        }
      } else if (inCrmSection || isCrmKeyRow) {
        const crmCells = cells.filter((cell) => !isOtherRepoCell(cell, definedRefLabels));
        if (crmCells.length > 0) crmSegments.push(crmCells.join(" | "));
      } else {
        for (const cell of cells) {
          if (mentionsArchwayCrm(cell, definedRefLabels)) crmSegments.push(cell);
        }
      }
    } else {
      crmSegments.push(line);
    }
  }
  return crmSegments;
}

export function verifyCrmDrift(profileMd, crmRepo, errors = []) {
  const fail = (msg) => errors.push(msg);
  if (!crmRepo) return errors;

  if (crmRepo.latestRelease) {
    const crmReleaseUrl = `https://github.com/Archway-AI/archway-crm/releases/tag/${crmRepo.latestRelease}`;
    if (!profileMd.includes(crmReleaseUrl)) {
      fail(`profile/README.md must link Archway CRM release ${crmReleaseUrl}`);
    }
  }
  const crmDatabaseDocsUrl =
    crmRepo.databaseDocsUrl || "https://github.com/Archway-AI/archway-crm/blob/main/docs/database.md";
  if (!profileMd.includes(crmDatabaseDocsUrl)) {
    fail(`profile/README.md must link ${crmDatabaseDocsUrl} for live archway-crm schema counts`);
  }

  const definedRefLabels = extractLinkRefLabels(profileMd);
  for (const segment of extractCrmSegments(profileMd, definedRefLabels)) {
    const normalized = normalizeCrmMarkdown(segment, definedRefLabels);
    const rangeMatch = CRM_MIGRATION_RANGE_RE.exec(normalized);
    if (rangeMatch) {
      fail(
        `profile/README.md must not hardcode CRM migration range (${rangeMatch[0]}); link archway-crm/docs/database.md instead`,
      );
    }

    for (const match of normalized.matchAll(CRM_TABLE_COUNT_RE)) {
      if (isVersionOrProductPrefix(normalized, match.index)) continue;
      fail(
        `profile/README.md must not hardcode numeric CRM table count (${match[0]}); link archway-crm/docs/database.md instead`,
      );
    }

    for (const match of normalized.matchAll(CRM_MIGRATION_COUNT_RE)) {
      if (isVersionOrProductPrefix(normalized, match.index)) continue;
      fail(
        `profile/README.md must not hardcode numeric CRM migration count (${match[0]}); link archway-crm/docs/database.md instead`,
      );
    }

    for (const match of normalized.matchAll(CRM_MCP_TOOL_COUNT_RE)) {
      const numOffset = match[1] ? match.index : match.index + match[0].lastIndexOf(match[2]);
      if (isVersionOrProductPrefix(normalized, numOffset)) continue;
      fail(
        `profile/README.md must not hardcode numeric CRM MCP tool count (${match[0]}); link archway-crm/docs/COMPATIBILITY.md instead`,
      );
    }
  }

  return errors;
}

export function verifyProfileAgainstCatalog(profileMd, demoMd, catalog, repoByName, errors = []) {
  const fail = (msg) => errors.push(msg);
  // 1. Every public repo in catalog.json must be linked in profile/README.md
  for (const repo of catalog.publicRepositories) {
    if (!profileMd.includes(repo.url)) {
      fail(`profile/README.md is missing repository URL ${repo.url}`);
    }
  }

  // 2. Every release tag or download link in profile/README.md must match catalog.json latestRelease
  const releaseLinkRe =
    /https:\/\/github\.com\/Archway-AI\/([A-Za-z0-9._-]+)\/releases\/(tag|download)\/([^/\s)]+)(?:\/([^\s)]+))?/g;
  let relMatch;
  let releaseLinksChecked = 0;
  while ((relMatch = releaseLinkRe.exec(profileMd)) !== null) {
    releaseLinksChecked += 1;
    const [, repoName, kind, tag, assetName] = relMatch;
    const repo = repoByName.get(repoName);
    if (!repo) {
      fail(`profile/README.md references release for unlisted repo ${repoName}`);
      continue;
    }
    if (repo.latestRelease !== tag) {
      fail(
        `profile/README.md release link for ${repoName} uses ${tag}, expected ${repo.latestRelease} from catalog.json`,
      );
    }
    const isChecksumManifest = assetName === "SHA256SUMS.txt";
    if (kind === "download" && assetName && !assetName.includes(repo.latestRelease) && !isChecksumManifest) {
      fail(
        `profile/README.md download asset ${assetName} for ${repoName} does not match release ${repo.latestRelease}`,
      );
    }
  }
  if (releaseLinksChecked === 0) {
    fail("profile/README.md must include at least one verified release link");
  }

  const commerceRepo = repoByName.get("archway-commerce");
  if (commerceRepo && commerceRepo.latestRelease) {
    const commerceHeadingRe = /^####\s+Archway Commerce\s+\(`([^`]+)`\s+prebuilt multi-arch GHCR images\)/m;
    const headingMatch = commerceHeadingRe.exec(profileMd);
    if (!headingMatch) {
      fail("profile/README.md is missing the Archway Commerce prebuilt GHCR heading with version tag");
    } else if (headingMatch[1] !== commerceRepo.latestRelease) {
      fail(
        `profile/README.md Archway Commerce heading uses ${headingMatch[1]}, expected ${commerceRepo.latestRelease} from catalog.json`,
      );
    }

    const commerceReleaseUrl = `https://github.com/Archway-AI/archway-commerce/releases/tag/${commerceRepo.latestRelease}`;
    if (!profileMd.includes(commerceReleaseUrl)) {
      fail(`profile/README.md must link Archway Commerce release ${commerceReleaseUrl}`);
    }

    const expectedImageTag = commerceRepo.latestRelease.replace(/^v/, "");
    for (const image of ["archway-commerce", "archway-commerce-admin"]) {
      const expectedRef = `ghcr.io/archway-ai/${image}:${expectedImageTag}`;
      if (!profileMd.includes(expectedRef)) {
        fail(`profile/README.md must reference ${expectedRef} matching catalog.json`);
      }
    }

    const latestBetaMatch = /^v0\.1\.0-beta\.(\d+)$/.exec(commerceRepo.latestRelease);
    const commerceBetaRe = /\bv0\.1\.0-beta\.(\d+)\b/g;
    let betaMatch;
    while ((betaMatch = commerceBetaRe.exec(profileMd)) !== null) {
      const prefix = profileMd.slice(Math.max(0, betaMatch.index - 24), betaMatch.index);
      const isOlderBeta = !latestBetaMatch || Number(betaMatch[1]) < Number(latestBetaMatch[1]);
      const isHistoricalCapture = isOlderBeta && /\bcaptured on `?$/i.test(prefix);
      if (betaMatch[0] !== commerceRepo.latestRelease && !isHistoricalCapture) {
        fail(
          `profile/README.md contains stale Archway Commerce beta tag ${betaMatch[0]}, expected ${commerceRepo.latestRelease} from catalog.json`,
        );
      }
    }

    const commerceImageRe = /ghcr\.io\/archway-ai\/archway-commerce(?:-admin)?:(0\.1\.0-beta\.\d+)/g;
    let imgMatch;
    while ((imgMatch = commerceImageRe.exec(profileMd)) !== null) {
      if (imgMatch[1] !== expectedImageTag) {
        fail(
          `profile/README.md references stale Commerce image tag ${imgMatch[1]}, expected ${expectedImageTag} from catalog.json`,
        );
      }
    }
  }

  const dataRepo = repoByName.get("archway-data");
  if (dataRepo && dataRepo.latestRelease) {
    const dataHeadingRe = /^####\s+Archway Data\s+\(`([^`]+)`\s+native binary\)/m;
    const headingMatch = dataHeadingRe.exec(profileMd);
    if (!headingMatch) {
      fail("profile/README.md is missing the Archway Data native binary heading with version tag");
    } else if (headingMatch[1] !== dataRepo.latestRelease) {
      fail(
        `profile/README.md Archway Data heading uses ${headingMatch[1]}, expected ${dataRepo.latestRelease} from catalog.json`,
      );
    }
  }

  // 3. Every @archwayai/* package row in profile/README.md must match catalog.json 1-to-1
  const pkgSectionMatch = /## Live public packages[^\n]*\n([\s\S]*?)(?:\n---\n|\n## |$)/.exec(profileMd);
  if (!pkgSectionMatch) {
    fail("profile/README.md is missing the '## Live public packages' section");
  } else {
    const pkgSection = pkgSectionMatch[1];
    const rowRe =
      /^\|\s*\[`(@archwayai\/[a-z0-9-]+)`\]\((https:\/\/www\.npmjs\.com\/package\/@archwayai\/[a-z0-9-]+)\)\s*\|\s*`([^`]+)`\s*\|\s*\[`([A-Za-z0-9._-]+)`\]\((https:\/\/github\.com\/Archway-AI\/[A-Za-z0-9._-]+)\)\s*\|/gm;
    const seenInReadme = new Map();
    let rowMatch;
    while ((rowMatch = rowRe.exec(pkgSection)) !== null) {
      const [, pkgName, npmUrl, version, repoName, repoUrl] = rowMatch;
      if (seenInReadme.has(pkgName)) {
        fail(`profile/README.md lists duplicate npm package row: ${pkgName}`);
      }
      seenInReadme.set(pkgName, { npmUrl, version, repoName, repoUrl });
    }

    const catalogByPkg = new Map(catalog.npmPackages.map((p) => [p.name, p]));
    for (const [pkgName, expected] of catalogByPkg.entries()) {
      const actual = seenInReadme.get(pkgName);
      if (!actual) {
        fail(`profile/README.md Live public packages table is missing ${pkgName}`);
        continue;
      }
      if (actual.version !== expected.version) {
        fail(
          `profile/README.md lists ${pkgName} at ${actual.version}, expected ${expected.version} from catalog.json`,
        );
      }
      if (actual.repoName !== expected.repository) {
        fail(
          `profile/README.md lists ${pkgName} under repo ${actual.repoName}, expected ${expected.repository}`,
        );
      }
      if (actual.npmUrl !== expected.registryUrl) {
        fail(`profile/README.md lists ${pkgName} with URL ${actual.npmUrl}, expected ${expected.registryUrl}`);
      }
      const expectedRepoUrl = `https://github.com/Archway-AI/${expected.repository}`;
      if (actual.repoUrl !== expectedRepoUrl) {
        fail(`profile/README.md lists ${pkgName} repo URL ${actual.repoUrl}, expected ${expectedRepoUrl}`);
      }
    }
    for (const pkgName of seenInReadme.keys()) {
      if (!catalogByPkg.has(pkgName)) {
        fail(`profile/README.md lists ${pkgName} which is absent from catalog.json`);
      }
    }
  }

  // 4. Default local ports section must match every port in catalog.json
  const portsSectionMatch = /## Default local ports[^\n]*\n([\s\S]*?)(?:\n---\n|\n## |$)/.exec(profileMd);
  if (!portsSectionMatch) {
    fail("profile/README.md is missing the '## Default local ports' section");
  } else {
    const portsSection = portsSectionMatch[1];
    for (const repo of catalog.publicRepositories) {
      if (repo.ports.length === 0) continue;
      const lineRe = new RegExp(`^\\|[^\\n]*\\\`${repo.name.replace(".", "\\.")}\\\`[^\\n]*\\|$`, "m");
      const lineMatch = lineRe.exec(portsSection);
      if (!lineMatch) {
        fail(`profile/README.md Default local ports table is missing row for ${repo.name}`);
        continue;
      }
      for (const p of repo.ports) {
        const portToken = `\`${p.port}\``;
        if (!lineMatch[0].includes(portToken)) {
          fail(
            `profile/README.md Default local ports row for ${repo.name} is missing port ${portToken} (${p.service})`,
          );
        }
      }
    }
  }

  // 5. Key factual accuracy checks & structural drift guards
  if (/60-second/i.test(profileMd)) {
    fail("profile/README.md must not make a universal 60-second startup claim");
  }
  if (/--live\b/.test(profileMd)) {
    fail("profile/README.md must not advertise the unsupported --live demo flag");
  }
  if (/--live\b/.test(demoMd)) {
    fail("demos/growth-os-order-flow/README.md must not advertise the unsupported --live flag");
  }
  if (/\.\.\/archway-data\b/.test(profileMd)) {
    fail("profile/README.md archway-data quickstart must not collide on ./archway-data path");
  }

  // Structural CRM schema-count drift guard: cite latest release + live docs/database.md instead of hand-hardcoded main migration, table, or MCP tool counts
  verifyCrmDrift(profileMd, repoByName.get("archway-crm"), errors);

  // Structural 1-Click Codespaces guard: every codespaces.new link must match catalog.json 1-to-1
  const expectedCodespaces = new Map(
    catalog.publicRepositories
      .filter((r) => typeof r.codespacesUrl === "string")
      .map((r) => [r.name, r.codespacesUrl]),
  );
  const codespacesRe = /https:\/\/codespaces\.new\/Archway-AI\/([A-Za-z0-9._-]+)(\?[^\s)"]*)?/g;
  const seenCodespaces = new Map();
  let csMatch;
  while ((csMatch = codespacesRe.exec(profileMd)) !== null) {
    const fullUrl = csMatch[0];
    const repoName = csMatch[1];
    seenCodespaces.set(repoName, fullUrl);
    const expectedUrl = expectedCodespaces.get(repoName);
    if (!expectedUrl) {
      fail(
        `profile/README.md links GitHub Codespaces for ${repoName}, which does not declare codespacesUrl in catalog.json`,
      );
    } else if (fullUrl !== expectedUrl) {
      fail(`profile/README.md Codespaces URL for ${repoName} is ${fullUrl}, expected ${expectedUrl}`);
    }
  }
  for (const [repoName, expectedUrl] of expectedCodespaces.entries()) {
    if (!seenCodespaces.has(repoName)) {
      fail(`profile/README.md is missing verified 1-click Codespaces link ${expectedUrl}`);
    }
  }

  const compatUrl = "https://github.com/Archway-AI/archway-commerce/blob/main/docs/shopify-compatibility.md";
  if (!profileMd.includes(compatUrl)) {
    fail(`profile/README.md must link ${compatUrl}`);
  }
  const compatMatrixUrl = "https://github.com/Archway-AI/archway-commerce/blob/main/docs/compatibility-matrix.md";
  if (!profileMd.includes(compatMatrixUrl)) {
    fail(`profile/README.md must link ${compatMatrixUrl}`);
  }

  const demoLiveMatches = profileMd.match(/\.\/scripts\/demo-live\.sh/g) ?? [];
  if (demoLiveMatches.length < 2) {
    fail("profile/README.md must document ./scripts/demo-live.sh for both Archway Reviews and Archway Convert");
  }

  const topLines = profileMd.split("\n").slice(0, 60).join("\n");
  if (!topLines.includes("demos/growth-os-order-flow")) {
    fail("profile/README.md must link demos/growth-os-order-flow prominently within the first 60 lines");
  }
  if (!topLines.includes("demos/growth-os-live")) {
    fail("profile/README.md must link demos/growth-os-live prominently within the first 60 lines");
  }

  for (const companion of catalog.privateCompanions) {
    if (!profileMd.includes(companion.name)) {
      fail(`profile/README.md must transparently list private companion ${companion.name}`);
    }
  }

  return errors;
}

function main() {
  const errors = [];
  const fail = (msg) => errors.push(msg);

  const catalogRaw = readUtf8(CATALOG_PATH, fail);
  const profileMd = readUtf8(PROFILE_README_PATH, fail);
  const demoMd = readUtf8(DEMO_README_PATH, fail);
  const demoScript = readUtf8(DEMO_SCRIPT_PATH, fail);
  const liveDemoMd = readUtf8(LIVE_DEMO_README_PATH, fail);
  const liveDemoScript = readUtf8(LIVE_DEMO_SCRIPT_PATH, fail);

  let catalog = null;
  if (catalogRaw !== null) {
    try {
      catalog = JSON.parse(catalogRaw);
    } catch (err) {
      fail(`catalog.json is not valid JSON: ${err.message}`);
    }
  }

  let catalogState = null;
  if (catalog !== null) {
    catalogState = verifyCatalog(catalog, errors);
  }
  if (profileMd !== null) {
    verifyLinksAndHygiene(PROFILE_README_PATH, profileMd, errors);
  }
  if (demoMd !== null) {
    verifyLinksAndHygiene(DEMO_README_PATH, demoMd, errors);
  }
  if (liveDemoMd !== null) {
    verifyLinksAndHygiene(LIVE_DEMO_README_PATH, liveDemoMd, errors);
  }
  if (demoScript !== null && /<cmk_/.test(demoScript)) {
    fail("demos/growth-os-order-flow/demo.mjs: contains unquoted angle-bracket cmk placeholder");
  }
  if (liveDemoScript !== null && /<cmk_/.test(liveDemoScript)) {
    fail("demos/growth-os-live/run.mjs: contains unquoted angle-bracket cmk placeholder");
  }
  if (profileMd !== null && demoMd !== null && catalog !== null && catalogState) {
    verifyProfileAgainstCatalog(profileMd, demoMd, catalog, catalogState.repoByName, errors);
  }

  if (errors.length > 0) {
    console.error(`verify-profile FAILED (${errors.length} error${errors.length === 1 ? "" : "s"}):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  const totalPorts = catalog.publicRepositories.reduce((sum, r) => sum + r.ports.length, 0);
  const stacksWithPorts = catalog.publicRepositories.filter((r) => r.ports.length > 0).length;
  const devOnlyPorts = catalog.publicRepositories.reduce(
    (sum, r) => sum + r.ports.filter((p) => p.compose === "dev-only").length,
    0,
  );
  const singleHostAndAppPorts = totalPorts - devOnlyPorts;
  const codespacesCount = catalog.publicRepositories.filter((r) => typeof r.codespacesUrl === "string").length;
  console.log(
    `verify-profile PASS: ${catalog.publicRepositories.length} public repos, ` +
      `${catalog.privateCompanions.length} private companions disclosed, ` +
      `${catalog.npmPackages.length} npm packages verified, ` +
      `${codespacesCount} verified 1-click Codespaces repos, ` +
      `${totalPorts} cataloged ports verified across ${stacksWithPorts} stacks (${singleHostAndAppPorts} single-host/app, ${devOnlyPorts} dev-only, 0 collisions), ` +
      `0 broken local/self-repo links (external links checked by URL format only, not live HTTP), 0 hygiene violations.`,
  );
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main();
}
