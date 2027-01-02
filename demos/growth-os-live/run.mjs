#!/usr/bin/env node
/**
 * Live multi-engine Growth OS proof runner.
 *
 * Connects three real Archway engines on Docker + PostgreSQL 18 with zero simulated
 * product servers:
 *   1. Archway Commerce (prebuilt multi-arch GHCR images + PG 18)
 *   2. Archway Connections (PG 18 forced RLS + API + Delivery Worker)
 *   3. Archway Action Ledger (PG 18 append-only al_receipts + governance server)
 *
 * Run from a fresh Archway-AI/.github checkout:
 *   node demos/growth-os-live/run.mjs
 */

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DEFAULT_REFS = Object.freeze({
  commerce: "v0.1.0-beta.13",
  connections: "main",
  actionLedger: "main",
});

const REPO_URLS = Object.freeze({
  commerce: "https://github.com/Archway-AI/archway-commerce.git",
  connections: "https://github.com/Archway-AI/archway-connections.git",
  actionLedger: "https://github.com/Archway-AI/archway-action-ledger.git",
});

const API_VERSION = "2026-10";
const STOREFRONT_TOKEN = "prototype-not-a-secret";
const DISCOUNT_CODE = "WELCOME10";
const GIFT_CARD_CODE = "DEMO-GIFT-CARD-2026";
const BUYER_EMAIL = "demo@example.com";
const SAFE_GIT_REF_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/;
const SHA40_RE = /^[0-9a-f]{40}$/i;
const COMMERCE_RELEASE_TAG_RE = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;
const SAFE_IMAGE_TAG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function formatUsage() {
  return [
    "Usage: node demos/growth-os-live/run.mjs [options]",
    "",
    "Boots live Archway Commerce (prebuilt GHCR), Archway Connections, and Archway Action Ledger",
    "on Docker + PostgreSQL 18, runs the 4-stage cross-engine order/consent/governance/refund proof,",
    "verifies the 7-link receipt chain offline, and tears down all containers, volumes, and temp clones.",
    "",
    "Options:",
    "  --json                        Print redacted JSON summary to stdout",
    "  --out <path>                  Write redacted JSON summary to <path>",
    `  --commerce-ref <ref>          Archway Commerce release tag (default: ${DEFAULT_REFS.commerce})`,
    "  --commerce-image-tag <tag>    Explicit GHCR Commerce image tag (required for non-tag --commerce-ref)",
    `  --connections-ref <ref>       Archway Connections tag/branch/SHA (default: ${DEFAULT_REFS.connections})`,
    `  --action-ledger-ref <ref>     Archway Action Ledger tag/branch/SHA (default: ${DEFAULT_REFS.actionLedger})`,
    "  --commerce-dir <path>         Use an existing local archway-commerce checkout (never deleted)",
    "  --connections-dir <path>      Use an existing local archway-connections checkout (never deleted)",
    "  --action-ledger-dir <path>    Use an existing local archway-action-ledger checkout (never deleted)",
    "  --work-dir <path>             Parent directory for this run's unique temporary scratch folder",
    "  --keep-workdir                Preserve this run's temporary scratch folder after teardown",
    "  -h, --help                    Show this help text and exit",
  ].join("\n");
}

export function parseCliArgs(argv) {
  const config = {
    help: false,
    json: false,
    outPath: null,
    commerceRef: DEFAULT_REFS.commerce,
    commerceImageTag: null,
    connectionsRef: DEFAULT_REFS.connections,
    actionLedgerRef: DEFAULT_REFS.actionLedger,
    commerceDir: null,
    connectionsDir: null,
    actionLedgerDir: null,
    workDir: null,
    keepWorkdir: false,
  };

  const valueFlags = new Map([
    ["--out", "outPath"],
    ["--commerce-ref", "commerceRef"],
    ["--commerce-image-tag", "commerceImageTag"],
    ["--connections-ref", "connectionsRef"],
    ["--action-ledger-ref", "actionLedgerRef"],
    ["--commerce-dir", "commerceDir"],
    ["--connections-dir", "connectionsDir"],
    ["--action-ledger-dir", "actionLedgerDir"],
    ["--work-dir", "workDir"],
  ]);

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      config.help = true;
      continue;
    }
    if (arg === "--json") {
      config.json = true;
      continue;
    }
    if (arg === "--keep-workdir") {
      config.keepWorkdir = true;
      continue;
    }
    if (valueFlags.has(arg)) {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        throw new Error(`Missing value for ${arg}`);
      }
      config[valueFlags.get(arg)] = next;
      i += 1;
      continue;
    }
    throw new Error(`Unsupported flag: ${arg}`);
  }

  return config;
}

export function resolveCommerceImageTag(commerceRef, explicitImageTag = null) {
  if (explicitImageTag !== null && explicitImageTag !== undefined) {
    if (typeof explicitImageTag !== "string" || !SAFE_IMAGE_TAG_RE.test(explicitImageTag)) {
      throw new Error(`Invalid --commerce-image-tag: ${JSON.stringify(explicitImageTag)}`);
    }
    return explicitImageTag;
  }
  const match = COMMERCE_RELEASE_TAG_RE.exec(String(commerceRef ?? ""));
  if (!match) {
    throw new Error(
      `--commerce-ref (${JSON.stringify(commerceRef)}) must be a semver release tag (for example ${DEFAULT_REFS.commerce}) so --prebuilt pins the matching GHCR image, or pass --commerce-image-tag explicitly`,
    );
  }
  return match[1];
}

export function validateConfig(config) {
  const refs = [
    ["--commerce-ref", config.commerceRef],
    ["--connections-ref", config.connectionsRef],
    ["--action-ledger-ref", config.actionLedgerRef],
  ];
  for (const [flag, ref] of refs) {
    if (typeof ref !== "string" || !SAFE_GIT_REF_RE.test(ref) || ref.includes("..") || ref.endsWith("/")) {
      throw new Error(`Invalid git ref for ${flag}: ${JSON.stringify(ref)}`);
    }
  }

  resolveCommerceImageTag(config.commerceRef, config.commerceImageTag ?? null);

  if (config.outPath !== null && (!config.outPath.trim() || config.outPath.includes("\0"))) {
    throw new Error("Invalid --out path");
  }
  if (config.workDir !== null && (!config.workDir.trim() || config.workDir.includes("\0"))) {
    throw new Error("Invalid --work-dir path");
  }

  const dirs = [
    ["--commerce-dir", config.commerceDir],
    ["--connections-dir", config.connectionsDir],
    ["--action-ledger-dir", config.actionLedgerDir],
  ];
  for (const [flag, dirPath] of dirs) {
    if (dirPath !== null) {
      const resolved = path.resolve(dirPath);
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
        throw new Error(`${flag} directory does not exist: ${dirPath}`);
      }
    }
  }

  return config;
}

export function prepareRunScratchDir(workDir = null) {
  const parentDir = workDir ? path.resolve(workDir) : os.tmpdir();
  fs.mkdirSync(parentDir, { recursive: true });
  return fs.mkdtempSync(path.join(parentDir, "archway-growth-os-live-"));
}

export function evaluateTeardown({ dockerComposeDown, remainingByProject, workdirRemoved, keepWorkdir }) {
  const issues = [];
  for (const [proj, res] of Object.entries(dockerComposeDown ?? {})) {
    if (res.exitCode !== 0) {
      issues.push(`docker compose down failed for ${proj} (exit ${res.exitCode})`);
    }
  }
  for (const [proj, rem] of Object.entries(remainingByProject ?? {})) {
    if (rem.containersExitCode !== 0) {
      issues.push(`docker ps inventory failed for ${proj} (exit ${rem.containersExitCode})`);
    } else if (rem.containers.length > 0) {
      issues.push(`${rem.containers.length} container(s) remained for ${proj}`);
    }
    if (rem.volumesExitCode !== 0) {
      issues.push(`docker volume ls inventory failed for ${proj} (exit ${rem.volumesExitCode})`);
    } else if (rem.volumes.length > 0) {
      issues.push(`${rem.volumes.length} volume(s) remained for ${proj}`);
    }
  }
  const dockerClean = issues.length === 0;
  if (!keepWorkdir && dockerClean && !workdirRemoved) {
    issues.push("temporary run scratch directory was not removed");
  }
  return { ok: issues.length === 0, dockerClean, issues };
}

export function createRedactor() {
  const secrets = new Set();

  function registerSecret(val) {
    if (typeof val === "string" && val.trim().length >= 8) {
      secrets.add(val.trim());
    }
  }

  function registerUrlSecrets(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl.trim()) return;
    const queryKeyRe = /[?&](?:key|token|confirm_token)=([^&#\s"'<>]+)/gi;
    for (const match of rawUrl.matchAll(queryKeyRe)) {
      if (match[1]) registerSecret(decodeURIComponent(match[1]));
      if (match[1]) registerSecret(match[1]);
    }
  }

  function registerDotenvFile(dotenvPath) {
    if (!fs.existsSync(dotenvPath)) return;
    const skip = new Set([
      "ARCHWAY_ADMIN_TOKEN_ORG",
      "COMMERCE_PORT",
      "ADMIN_PORT",
      "POSTGRES_APP_USER",
      "ARCHWAY_IMAGE_TAG",
      "COMMERCE_IMAGE_TAG",
    ]);
    for (const rawLine of fs.readFileSync(dotenvPath, "utf8").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const eq = line.indexOf("=");
      const key = line.slice(0, eq).trim();
      const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (skip.has(key) || val.length < 8) continue;
      registerSecret(val);
    }
  }

  function redactText(text) {
    let out = String(text ?? "");
    const sorted = [...secrets].sort((a, b) => b.length - a.length);
    for (const s of sorted) {
      out = out.split(s).join("[REDACTED]");
    }
    out = out.replace(/cmk_[A-Za-z0-9._-]+/g, "[REDACTED_OWNER_KEY]");
    out = out.replace(/al_(?:live|dev)_[A-Za-z0-9_-]{12,}/g, "[REDACTED_AL_KEY]");
    out = out.replace(/wk_[A-Za-z0-9_-]{12,}/g, "[REDACTED_WRITE_KEY]");
    out = out.replace(/war_v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "war_v1.[REDACTED_WARRANT]");
    out = out.replace(/([?&](?:key|token|confirm_token)=)[^&#\s"'<>]+/gi, "$1[REDACTED_KEY]");
    out = out.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/g, "$1[REDACTED_TOKEN]");
    out = out.replace(/(better-auth\.session_token=)[^;\s"']+/gi, "$1[REDACTED_COOKIE]");
    out = out.replace(/(postgres(?:ql)?:\/\/)[^:\s/]+:[^@\s/]+@/gi, "$1[REDACTED_CREDENTIALS]@");
    return out;
  }

  function sanitizeValue(value) {
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    if (typeof value === "bigint") {
      return value.toString();
    }
    if (typeof value === "string") {
      return redactText(value);
    }
    if (Array.isArray(value)) {
      return value.map(sanitizeValue);
    }
    if (value && typeof value === "object") {
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        out[k] = sanitizeValue(v);
      }
      return out;
    }
    return value;
  }

  function assertNoLeaks(serialized) {
    for (const secret of secrets) {
      if (secret && serialized.includes(secret)) {
        throw new Error("Secret redaction self-check failed: registered secret appeared in output");
      }
    }
    const forbiddenPatterns = [
      { label: "cmk_ owner key", re: /\bcmk_[A-Za-z0-9._-]+/ },
      { label: "al_dev_/al_live_ key", re: /\bal_(?:dev|live)_[A-Za-z0-9_-]{12,}/ },
      { label: "wk_ write key", re: /\bwk_[A-Za-z0-9_-]{12,}/ },
      { label: "raw war_v1 warrant", re: /\bwar_v1\.ey[A-Za-z0-9_-]+/ },
      { label: "unredacted query key/token", re: /[?&](?:key|token|confirm_token)=(?!\[REDACTED_KEY\])[^&#\s"'<>]+/i },
      { label: "unredacted Better Auth cookie", re: /better-auth\.session_token=(?!\[REDACTED_COOKIE\])[^;\s"']+/i },
      { label: "unredacted PostgreSQL password", re: /postgres(?:ql)?:\/\/(?!\[REDACTED_CREDENTIALS\]@)[^:\s/]+:[^@\s/]+@/i },
    ];
    for (const rule of forbiddenPatterns) {
      if (rule.re.test(serialized)) {
        throw new Error(`Secret redaction self-check failed: ${rule.label} appeared in output`);
      }
    }
  }

  return {
    registerSecret,
    registerUrlSecrets,
    registerDotenvFile,
    redactText,
    sanitizeValue,
    assertNoLeaks,
  };
}

export function amountToMinor(amountStr) {
  const m = /^(-?\d+)(?:\.(\d{1,2}))?$/.exec(String(amountStr).trim());
  if (!m) {
    throw new Error(`Cannot parse minor units from ${JSON.stringify(amountStr)}`);
  }
  const sign = m[1].startsWith("-") ? -1 : 1;
  const whole = Math.abs(Number.parseInt(m[1], 10));
  const frac = Number.parseInt((m[2] ?? "").padEnd(2, "0"), 10);
  return sign * (whole * 100 + frac);
}

function decodeHtmlAttr(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function parseAttributes(tag) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  for (const match of tag.matchAll(re)) {
    const name = match[1].toLowerCase();
    const raw = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[name] = decodeHtmlAttr(raw);
  }
  return attrs;
}

export function parseReviewConfirmForm(html, baseUrl) {
  const formRe = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  for (const match of html.matchAll(formRe)) {
    const attrs = parseAttributes(match[1] ?? "");
    if ((attrs.method ?? "").toLowerCase() !== "post") continue;
    if (!attrs.action) continue;
    const fields = new URLSearchParams();
    const inputRe = /<input\b([^>]*)>/gi;
    for (const inputMatch of (match[2] ?? "").matchAll(inputRe)) {
      const inputAttrs = parseAttributes(inputMatch[1] ?? "");
      if ((inputAttrs.type ?? "").toLowerCase() !== "hidden") continue;
      if (inputAttrs.name) fields.append(inputAttrs.name, inputAttrs.value ?? "");
    }
    if (!fields.has("confirm_token") && attrs.id !== "zero-due-confirm-form") continue;
    return { actionUrl: new URL(attrs.action, baseUrl), fields };
  }
  throw new Error("Hosted checkout review HTML did not contain POST confirm_token form");
}

export function normalizePgDeliveryRow(row) {
  return {
    ...row,
    delivered_at:
      row.delivered_at instanceof Date
        ? row.delivered_at.toISOString()
        : row.delivered_at ?? null,
  };
}

export function countListResponse(body, ...keys) {
  if (Array.isArray(body)) return body.length;
  if (body && typeof body === "object") {
    for (const key of keys) {
      if (Array.isArray(body[key])) return body[key].length;
    }
  }
  return 0;
}

export function resolveApprovalReceipts(exportedReceipts, actionId) {
  if (!Array.isArray(exportedReceipts)) {
    throw new Error("exportedReceipts must be an array");
  }
  const approvalReceipt = exportedReceipts.find(
    (r) => r.verb === "action.approved" && r.actionId === actionId,
  );
  const warrantIssuedReceipt = exportedReceipts.find(
    (r) => r.verb === "action.warrant_issued" && r.actionId === actionId,
  );
  if (!approvalReceipt) {
    throw new Error(`Missing action.approved receipt for action ${actionId}`);
  }
  if (!warrantIssuedReceipt) {
    throw new Error(`Missing action.warrant_issued receipt for action ${actionId}`);
  }
  if (!(approvalReceipt.seq < warrantIssuedReceipt.seq)) {
    throw new Error(
      `Expected action.approved (seq ${approvalReceipt.seq}) before action.warrant_issued (seq ${warrantIssuedReceipt.seq})`,
    );
  }
  return {
    approvalReceiptId: approvalReceipt.id,
    approvalReceiptSeq: approvalReceipt.seq,
    approvalReceiptVerb: approvalReceipt.verb,
    warrantIssuedReceiptId: warrantIssuedReceipt.id,
    warrantIssuedReceiptSeq: warrantIssuedReceipt.seq,
    warrantIssuedReceiptVerb: warrantIssuedReceipt.verb,
  };
}

export function buildOperatorApprovalSummary({
  approveStatus,
  actionStatus,
  approvalReceipts,
  operatorUserId,
  agentId,
  operatorEmail,
}) {
  return {
    httpStatus: approveStatus,
    statusAfterApproval: actionStatus,
    approvalMode: "separate-principal-automated-operator",
    liveHumanReviewPerformed: false,
    approvalQualification:
      "Authenticated Better Auth operator session separate from the agent API key, submitted programmatically by this runner (not an interactive live human browser review).",
    operatorUserId,
    operatorEmail,
    distinctOperatorPrincipalVerified: Boolean(operatorUserId && agentId && operatorUserId !== agentId),
    approvalReceiptId: approvalReceipts.approvalReceiptId,
    approvalReceiptSeq: approvalReceipts.approvalReceiptSeq,
    approvalReceiptVerb: approvalReceipts.approvalReceiptVerb,
    warrantIssuedReceiptId: approvalReceipts.warrantIssuedReceiptId,
    warrantIssuedReceiptSeq: approvalReceipts.warrantIssuedReceiptSeq,
    warrantIssuedReceiptVerb: approvalReceipts.warrantIssuedReceiptVerb,
  };
}

export function writeReceiptFile(filePath, content) {
  const absOut = path.resolve(filePath);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  const fd = fs.openSync(absOut, "w", 0o600);
  try {
    fs.fchmodSync(fd, 0o600);
    fs.writeFileSync(fd, content, "utf8");
  } finally {
    fs.closeSync(fd);
  }
  return absOut;
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    const reason = signal.reason;
    throw reason instanceof Error ? reason : new Error(String(reason ?? "Operation cancelled"));
  }
}

function runSync(cmd, args, opts = {}) {
  const t0 = performance.now();
  const res = spawnSync(cmd, args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  });
  const elapsedS = Number(((performance.now() - t0) / 1000).toFixed(3));
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
    elapsedS,
  };
}

export function runAsync(cmd, args, opts = {}, signal = null) {
  throwIfAborted(signal);
  const t0 = performance.now();
  const { timeout = 300_000, ...spawnOpts } = opts;
  const useProcessGroup = process.platform !== "win32";
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: ["ignore", "pipe", "pipe"],
      detached: useProcessGroup,
      ...spawnOpts,
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    let killTimer = null;
    let forceCloseTimer = null;

    const killTree = (sig) => {
      if (!child.pid) return;
      if (useProcessGroup) {
        try {
          process.kill(-child.pid, sig);
          return;
        } catch {
          // Fall back to direct child kill if process group no longer exists.
        }
      }
      try {
        child.kill(sig);
      } catch {
        // Already exited.
      }
    };

    const cleanup = () => {
      clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      if (forceCloseTimer) clearTimeout(forceCloseTimer);
      if (signal) signal.removeEventListener("abort", onAbort);
    };

    const finish = (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (signal?.aborted) {
        const reason = signal.reason;
        reject(reason instanceof Error ? reason : new Error(String(reason ?? "Operation cancelled")));
        return;
      }
      const elapsedS = Number(((performance.now() - t0) / 1000).toFixed(3));
      resolve({
        status: code ?? 1,
        stdout,
        stderr,
        elapsedS,
      });
    };

    const terminateChild = () => {
      killTree("SIGTERM");
      if (!killTimer) {
        killTimer = setTimeout(() => {
          killTree("SIGKILL");
          forceCloseTimer = setTimeout(() => {
            child.stdout?.destroy();
            child.stderr?.destroy();
            finish(child.exitCode ?? 1);
          }, 1500);
        }, 4000);
      }
    };

    const onAbort = () => {
      terminateChild();
    };
    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }

    const timeoutTimer = setTimeout(() => {
      stderr += `\nTimed out after ${timeout}ms`;
      terminateChild();
    }, timeout);

    child.stdout.on("data", (d) => {
      stdout += String(d);
    });
    child.stderr.on("data", (d) => {
      stderr += String(d);
    });
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    });
    child.on("close", (code) => {
      finish(code);
    });
  });
}

function requireTools() {
  const nodeMajor = Number.parseInt(process.versions.node.split(".")[0], 10);
  if (nodeMajor < 24) {
    throw new Error(`Node.js 24+ is required (found ${process.version})`);
  }
  const checks = [
    ["docker", ["--version"], "Docker is required to boot PostgreSQL 18 and prebuilt Commerce images."],
    ["docker", ["compose", "version"], "Docker Compose v2 plugin (`docker compose`) is required."],
    ["docker", ["info", "--format", "{{.ServerVersion}}"], "Docker daemon must be running."],
    ["git", ["--version"], "git is required to clone Archway repositories."],
    ["pnpm", ["--version"], "pnpm 10+ is required to install Connections and Action Ledger workspaces."],
  ];
  for (const [cmd, args, hint] of checks) {
    const res = runSync(cmd, args, { timeout: 15_000 });
    if (res.status !== 0) {
      throw new Error(`Prerequisite failed (${cmd} ${args.join(" ")}): ${hint}\n${res.stderr || res.stdout}`);
    }
  }
}

function resolveDockerComposePluginPath() {
  const pluginsRaw = runSync("docker", ["info", "--format", "{{json .ClientInfo.Plugins}}"]).stdout.trim();
  try {
    const plugins = JSON.parse(pluginsRaw);
    const match = Array.isArray(plugins) ? plugins.find((p) => p?.Name === "compose") : null;
    if (match?.Path && fs.existsSync(match.Path)) return match.Path;
  } catch {
    // Fall back to standard system locations below.
  }
  const candidates = [
    "/usr/libexec/docker/cli-plugins/docker-compose",
    "/usr/lib/docker/cli-plugins/docker-compose",
    "/usr/local/lib/docker/cli-plugins/docker-compose",
    "/opt/homebrew/lib/docker/cli-plugins/docker-compose",
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error("Could not locate host docker-compose CLI plugin path");
}

async function cloneShallow(repoUrl, ref, destDir, signal = null) {
  if (SHA40_RE.test(ref)) {
    fs.mkdirSync(destDir, { recursive: true });
    for (const args of [
      ["init", "-q"],
      ["remote", "add", "origin", repoUrl],
      ["fetch", "--depth", "1", "origin", ref],
      ["checkout", "-q", "FETCH_HEAD"],
    ]) {
      const r = await runAsync("git", args, { cwd: destDir, timeout: 120_000 }, signal);
      if (r.status !== 0) {
        throw new Error(`git ${args.join(" ")} failed for ${repoUrl}@${ref}: ${r.stderr || r.stdout}`);
      }
    }
    return;
  }
  const r = await runAsync("git", ["clone", "--depth", "1", "--branch", ref, repoUrl, destDir], {
    timeout: 180_000,
  }, signal);
  if (r.status !== 0) {
    throw new Error(`git clone failed for ${repoUrl}@${ref}: ${r.stderr || r.stdout}`);
  }
}

async function ensurePnpmWorkspace(dir, buildFilters = [], signal = null) {
  const pnpmEnv = {
    ...process.env,
    COREPACK_ENABLE_STRICT: "0",
    pnpm_config_manage_package_manager_versions: "false",
  };
  if (!fs.existsSync(path.join(dir, "node_modules"))) {
    const installRes = await runAsync("pnpm", ["install", "--frozen-lockfile"], {
      cwd: dir,
      env: pnpmEnv,
      timeout: 300_000,
    }, signal);
    if (installRes.status !== 0) {
      throw new Error(`pnpm install failed in ${dir}:\n${installRes.stderr || installRes.stdout}`);
    }
  }
  if (buildFilters.length > 0) {
    const filterArgs = buildFilters.flatMap((pkg) => ["--filter", pkg]);
    const buildRes = await runAsync("pnpm", [...filterArgs, "build"], {
      cwd: dir,
      env: pnpmEnv,
      timeout: 240_000,
    }, signal);
    if (buildRes.status !== 0) {
      throw new Error(`pnpm build failed in ${dir}:\n${buildRes.stderr || buildRes.stdout}`);
    }
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

function sleep(ms, signal = null) {
  if (signal?.aborted) {
    return Promise.reject(
      signal.reason instanceof Error ? signal.reason : new Error(String(signal.reason ?? "Operation cancelled")),
    );
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const reason = signal.reason;
      reject(reason instanceof Error ? reason : new Error(String(reason ?? "Operation cancelled")));
    };
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function fetchText(url, opts = {}, signal = null, timeoutMs = 30_000) {
  throwIfAborted(signal);
  const t0 = performance.now();
  const controller = new AbortController();
  const onParentAbort = () => controller.abort(signal.reason);
  if (signal) signal.addEventListener("abort", onParentAbort, { once: true });
  const timer = setTimeout(() => controller.abort(new Error(`HTTP request timed out after ${timeoutMs}ms`)), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: controller.signal });
    const text = await res.text();
    const elapsedMs = Number((performance.now() - t0).toFixed(2));
    return {
      status: res.status,
      ok: res.ok,
      headers: res.headers,
      text,
      elapsedMs,
    };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onParentAbort);
  }
}

async function fetchJson(url, opts = {}, signal = null, timeoutMs = 30_000) {
  const res = await fetchText(url, opts, signal, timeoutMs);
  let json = null;
  try {
    json = res.text ? JSON.parse(res.text) : null;
  } catch {
    json = null;
  }
  return { ...res, json };
}

async function fetchGql(url, headers, query, variables = {}, signal = null) {
  const res = await fetchJson(
    url,
    {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ query, variables }),
    },
    signal,
  );
  if (!res.ok || !res.json || res.json.errors || !res.json.data) {
    throw new Error(
      `GraphQL ${url} failed (HTTP ${res.status}): ${JSON.stringify(res.json?.errors ?? res.text)}`,
    );
  }
  return res.json;
}

export async function runBoundedPgQuery(
  ClientCtor,
  connectionString,
  sqlText,
  params = [],
  { signal = null, timeoutMs = 15_000 } = {},
) {
  throwIfAborted(signal);
  const client = new ClientCtor({
    connectionString,
    connectionTimeoutMillis: timeoutMs,
    query_timeout: timeoutMs,
    statement_timeout: timeoutMs,
  });
  // Prevent uncaught EventEmitter errors when destroying a socket on abort/timeout.
  client.on?.("error", () => {});

  let timer = null;
  let onAbort = null;
  const closeFast = () => {
    try {
      client.connection?.stream?.destroy();
    } catch {
      // Ignore stream teardown errors.
    }
    return Promise.race([
      Promise.resolve().then(() => client.end()).catch(() => {}),
      sleep(2000),
    ]);
  };

  try {
    const cancelPromise = new Promise((_, reject) => {
      onAbort = () => {
        const reason = signal.reason;
        const err = reason instanceof Error ? reason : new Error(String(reason ?? "Operation cancelled"));
        void closeFast();
        reject(err);
      };
      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
      }
      timer = setTimeout(() => {
        void closeFast();
        reject(new Error(`PostgreSQL operation timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });
    // Attach a no-op catch handler so a race winner does not produce an unhandled rejection.
    cancelPromise.catch(() => {});

    const workPromise = (async () => {
      await client.connect();
      throwIfAborted(signal);
      return await client.query(sqlText, params);
    })();
    workPromise.catch(() => {});

    return await Promise.race([workPromise, cancelPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    if (signal && onAbort) signal.removeEventListener("abort", onAbort);
    await closeFast();
  }
}

export async function waitHealthy(url, label, timeoutMs = 30_000, signal = null, managedProc = null) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = "timeout";
  while (true) {
    throwIfAborted(signal);
    if (managedProc) managedProc.assertRunning();
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) break;

    const controller = new AbortController();
    const onParentAbort = () => controller.abort(signal.reason);
    if (signal) signal.addEventListener("abort", onParentAbort, { once: true });
    const unsubProcFail = managedProc
      ? managedProc.onFailure((err) => controller.abort(err))
      : null;
    const timer = setTimeout(() => controller.abort(new Error("request timeout")), remainingMs);
    try {
      const r = await fetch(url, { signal: controller.signal });
      const text = await r.text();
      if (r.ok) {
        try {
          return text ? JSON.parse(text) : { ok: true };
        } catch {
          return { ok: true };
        }
      }
      lastErr = `HTTP ${r.status}`;
    } catch (err) {
      throwIfAborted(signal);
      if (managedProc) managedProc.assertRunning();
      lastErr = err instanceof Error ? err.message : String(err);
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onParentAbort);
      if (unsubProcFail) unsubProcFail();
    }

    const sleepMs = Math.min(150, deadline - Date.now());
    if (sleepMs <= 0) break;
    await sleep(sleepMs, signal);
  }
  throw new Error(`${label} at ${url} did not become healthy within ${timeoutMs}ms (${lastErr})`);
}

export function spawnManaged(name, cmd, args, opts = {}) {
  const child = spawn(cmd, args, {
    stdio: ["ignore", "pipe", "pipe"],
    ...opts,
  });
  let stdout = "";
  let stderr = "";
  let spawned = false;
  let stopping = false;
  let failureError = null;
  const failureListeners = new Set();
  const spawnWaiters = [];

  const notifyFailure = (err) => {
    if (!failureError) {
      failureError = err;
    }
    while (spawnWaiters.length > 0) {
      const waiter = spawnWaiters.shift();
      waiter.reject(failureError);
    }
    for (const cb of failureListeners) {
      cb(failureError);
    }
    failureListeners.clear();
  };

  child.on("spawn", () => {
    spawned = true;
    while (spawnWaiters.length > 0) {
      const waiter = spawnWaiters.shift();
      waiter.resolve();
    }
  });
  child.on("error", (err) => {
    notifyFailure(new Error(`Failed to start ${name} (${cmd}): ${err.message}`, { cause: err }));
  });
  child.on("exit", (code, sig) => {
    if (!stopping) {
      notifyFailure(
        new Error(`${name} exited unexpectedly (code=${code ?? "null"}, signal=${sig ?? "null"})`),
      );
    }
  });
  child.stdout?.on("data", (d) => {
    stdout += String(d);
  });
  child.stderr?.on("data", (d) => {
    stderr += String(d);
  });

  return {
    name,
    child,
    getStdout: () => stdout,
    getStderr: () => stderr,
    waitForSpawn() {
      if (failureError) return Promise.reject(failureError);
      if (spawned) return Promise.resolve();
      return new Promise((resolve, reject) => {
        spawnWaiters.push({ resolve, reject });
      });
    },
    assertRunning() {
      if (failureError) throw failureError;
    },
    onFailure(cb) {
      if (failureError) {
        cb(failureError);
        return () => {};
      }
      failureListeners.add(cb);
      return () => failureListeners.delete(cb);
    },
    async stop() {
      stopping = true;
      if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
      try {
        child.kill("SIGTERM");
      } catch {
        return;
      }
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          try {
            child.kill("SIGKILL");
          } catch {
            // Process already exited.
          }
          resolve();
        }, 6000);
        child.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
  };
}

function startWebhookSink(port) {
  const destA = [];
  const destB = [];
  const other = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const rawBody = Buffer.concat(chunks).toString("utf8");
      const record = {
        receivedAtUtc: new Date().toISOString(),
        method: req.method,
        url: req.url,
        headers: { ...req.headers },
        rawBody,
        bodyJson: (() => {
          try {
            return JSON.parse(rawBody);
          } catch {
            return null;
          }
        })(),
      };
      if (req.url === "/dest-a-fulfillment") destA.push(record);
      else if (req.url === "/dest-b-marketing") destB.push(record);
      else other.push(record);

      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, route: req.url }));
    });
  });

  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => {
      resolve({
        origin: `http://127.0.0.1:${port}`,
        destAUrl: `http://127.0.0.1:${port}/dest-a-fulfillment`,
        destBUrl: `http://127.0.0.1:${port}/dest-b-marketing`,
        destA,
        destB,
        other,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

export async function runLiveGrowthOsProof(rawConfig = {}, { signal = null } = {}) {
  const config = validateConfig({
    help: false,
    json: false,
    outPath: null,
    commerceRef: DEFAULT_REFS.commerce,
    commerceImageTag: null,
    connectionsRef: DEFAULT_REFS.connections,
    actionLedgerRef: DEFAULT_REFS.actionLedger,
    commerceDir: null,
    connectionsDir: null,
    actionLedgerDir: null,
    workDir: null,
    keepWorkdir: false,
    ...rawConfig,
  });

  const commerceImageTag = resolveCommerceImageTag(config.commerceRef, config.commerceImageTag);
  requireTools();
  throwIfAborted(signal);

  const tRunStart = performance.now();
  const runId = randomBytes(4).toString("hex");
  const redactor = createRedactor();
  const managedProcs = [];
  let webhookSink = null;
  let commerceStarted = false;
  let connectionsPgStarted = false;
  let actionLedgerPgStarted = false;
  let commerceComposeEnv = null;
  let connectionsComposeEnv = null;
  let actionLedgerComposeEnv = null;

  const projectCommerce = `goslive${runId}commerce`;
  const projectConnections = `goslive${runId}connections`;
  const projectActionLedger = `goslive${runId}ledger`;

  // Always isolate run-owned artifacts in a unique scratch child directory so cleanup
  // can never touch pre-existing files inside a caller-supplied --work-dir.
  const runScratchDir = prepareRunScratchDir(config.workDir);

  const commerceDir = config.commerceDir ? path.resolve(config.commerceDir) : path.join(runScratchDir, "commerce");
  const connectionsDir = config.connectionsDir
    ? path.resolve(config.connectionsDir)
    : path.join(runScratchDir, "connections");
  const actionLedgerDir = config.actionLedgerDir
    ? path.resolve(config.actionLedgerDir)
    : path.join(runScratchDir, "action-ledger");
  const dockerAnonDir = path.join(runScratchDir, `.docker-anon-${runId}`);
  const connectionsComposeFile = path.join(runScratchDir, `connections-pg18-${runId}.compose.yml`);

  const log = (...args) => {
    if (!config.json) console.log(...args);
  };
  const httpJson = (url, opts = {}) => fetchJson(url, opts, signal);
  const httpText = (url, opts = {}) => fetchText(url, opts, signal);
  const gql = (url, headers, query, variables = {}) => fetchGql(url, headers, query, variables, signal);

  const result = {
    mode: "live-multi-engine",
    simulated: false,
    startedAtUtc: new Date().toISOString(),
    ok: false,
    host: {
      platform: process.platform,
      arch: runSync("uname", ["-m"]).stdout.trim(),
      nodeVersion: process.version,
      dockerVersion: runSync("docker", ["--version"]).stdout.trim(),
      dockerComposeVersion: runSync("docker", ["compose", "version"]).stdout.trim(),
    },
    repos: {},
    ports: {},
    stage1_commerce_checkout: {},
    stage2_connections_routing: {},
    stage3_action_ledger_governance: {},
    stage4_governed_refund_and_receipts: {},
    teardown: {},
  };

  try {
    // -----------------------------------------------------------------------
    // Step 0: Prepare shallow checkouts (when not supplied) and build engines
    // -----------------------------------------------------------------------
    if (!config.commerceDir) {
      log(`[Setup] Cloning Archway Commerce (${config.commerceRef})...`);
      await cloneShallow(REPO_URLS.commerce, config.commerceRef, commerceDir, signal);
    }
    if (!config.connectionsDir) {
      log(`[Setup] Cloning Archway Connections (${config.connectionsRef})...`);
      await cloneShallow(REPO_URLS.connections, config.connectionsRef, connectionsDir, signal);
    }
    if (!config.actionLedgerDir) {
      log(`[Setup] Cloning Archway Action Ledger (${config.actionLedgerRef})...`);
      await cloneShallow(REPO_URLS.actionLedger, config.actionLedgerRef, actionLedgerDir, signal);
    }

    log("[Setup] Preparing Connections & Action Ledger workspaces...");
    await ensurePnpmWorkspace(connectionsDir, [], signal);
    const alCoreDist = path.join(actionLedgerDir, "packages/core/dist/index.mjs");
    const alServerDist = path.join(actionLedgerDir, "packages/server/dist/bin.mjs");
    const needsAlBuild = !fs.existsSync(alCoreDist) || !fs.existsSync(alServerDist);
    await ensurePnpmWorkspace(
      actionLedgerDir,
      needsAlBuild ? ["@archwayai/action-ledger-core", "@archwayai/action-ledger-server"] : [],
      signal,
    );
    throwIfAborted(signal);

    const actionLedgerCore = await import(pathToFileURL(alCoreDist).href);
    const { verifyReceiptChain, verifyWarrantToken, canonicalDigest, DIGEST_DOMAINS } = actionLedgerCore;

    const connectionsSpec = await import(
      pathToFileURL(path.join(connectionsDir, "packages/spec/src/index.ts")).href
    );
    const { verifyWebhookSignature } = connectionsSpec;

    const requireFromConnections = createRequire(path.join(connectionsDir, "packages/server/package.json"));
    const pg = requireFromConnections("pg");
    const queryPg = (connectionString, sqlText, params = []) =>
      runBoundedPgQuery(pg.Client, connectionString, sqlText, params, { signal, timeoutMs: 15_000 });

    const commerceHead = runSync("git", ["-C", commerceDir, "rev-parse", "HEAD"]).stdout.trim();
    const commerceTagRes = runSync("git", ["-C", commerceDir, "describe", "--tags", "--exact-match"]);
    const commerceRefLabel = commerceTagRes.status === 0 ? commerceTagRes.stdout.trim() : config.commerceRef;
    const connectionsHead = runSync("git", ["-C", connectionsDir, "rev-parse", "HEAD"]).stdout.trim();
    const actionLedgerHead = runSync("git", ["-C", actionLedgerDir, "rev-parse", "HEAD"]).stdout.trim();

    result.repos = {
      commerce: {
        repo: "Archway-AI/archway-commerce",
        ref: commerceRefLabel,
        imageTag: commerceImageTag,
        commit: commerceHead,
      },
      connections: { repo: "Archway-AI/archway-connections", ref: config.connectionsRef, commit: connectionsHead },
      actionLedger: {
        repo: "Archway-AI/archway-action-ledger",
        ref: config.actionLedgerRef,
        commit: actionLedgerHead,
      },
    };

    const commercePort = await getFreePort();
    const commerceAdminPort = await getFreePort();
    const connectionsPgPort = await getFreePort();
    const connectionsApiPort = await getFreePort();
    const connectionsWorkerMetricsPort = await getFreePort();
    const webhookSinkPort = await getFreePort();
    const actionLedgerPgPort = await getFreePort();
    const actionLedgerApiPort = await getFreePort();

    result.ports = {
      commerceApi: commercePort,
      commerceAdmin: commerceAdminPort,
      connectionsPg18: connectionsPgPort,
      connectionsApi: connectionsApiPort,
      connectionsWorkerMetrics: connectionsWorkerMetricsPort,
      loopbackWebhookSink: webhookSinkPort,
      actionLedgerPg18: actionLedgerPgPort,
      actionLedgerApi: actionLedgerApiPort,
    };

    // Prepare isolated anonymous DOCKER_CONFIG (zero host registry credentials)
    const dockerHost = runSync("docker", [
      "context",
      "inspect",
      "--format",
      "{{.Endpoints.docker.Host}}",
    ]).stdout.trim();
    const composePluginPath = resolveDockerComposePluginPath();

    fs.rmSync(dockerAnonDir, { recursive: true, force: true });
    fs.mkdirSync(path.join(dockerAnonDir, "cli-plugins"), { recursive: true });
    fs.writeFileSync(path.join(dockerAnonDir, "config.json"), '{"auths":{}}\n', { mode: 0o600 });
    fs.symlinkSync(composePluginPath, path.join(dockerAnonDir, "cli-plugins", "docker-compose"));

    // =======================================================================
    // STAGE 1: LIVE ARCHWAY COMMERCE (PREBUILT MULTI-ARCH GHCR + PG 18)
    // =======================================================================
    throwIfAborted(signal);
    log(
      `[Stage 1] Booting live Archway Commerce ${commerceRefLabel} (--prebuilt image ${commerceImageTag}, anonymous GHCR)...`,
    );
    // Preserve any existing .env in caller-supplied --commerce-dir; only clear .env in our own fresh clone.
    if (!config.commerceDir) {
      fs.rmSync(path.join(commerceDir, ".env"), { force: true });
    }
    const commerceApiUrl = `http://127.0.0.1:${commercePort}`;
    commerceComposeEnv = {
      ...process.env,
      DOCKER_CONFIG: dockerAnonDir,
      COMPOSE_PROJECT_NAME: projectCommerce,
      COMMERCE_PORT: String(commercePort),
      ADMIN_PORT: String(commerceAdminPort),
      ARCHWAY_PUBLIC_URL: commerceApiUrl,
      ARCHWAY_STOREFRONT_URL: commerceApiUrl,
      ARCHWAY_IMAGE_TAG: commerceImageTag,
      COMMERCE_IMAGE_TAG: commerceImageTag,
      ...(dockerHost ? { DOCKER_HOST: dockerHost } : {}),
    };
    commerceStarted = true;
    const qsRes = await runAsync("./scripts/quickstart.sh", ["--prebuilt"], {
      cwd: commerceDir,
      env: commerceComposeEnv,
      timeout: 300_000,
    }, signal);
    redactor.registerDotenvFile(path.join(commerceDir, ".env"));

    const ownerMatch = /Demo owner key:\s*(cmk_\S+)/.exec(qsRes.stdout);
    const ownerKey = ownerMatch?.[1];
    if (ownerKey) redactor.registerSecret(ownerKey);

    if (qsRes.status !== 0 || !ownerKey) {
      throw new Error(
        `Commerce quickstart failed (exit ${qsRes.status}): ${redactor.redactText(qsRes.stderr + qsRes.stdout)}`,
      );
    }
    assert.ok(
      qsRes.stdout.includes("Pulling prebuilt images (docker-compose.prebuilt.yml)..."),
      "quickstart did not use prebuilt mode",
    );
    assert.ok(
      !qsRes.stdout.includes("Building engine and admin images"),
      "quickstart unexpectedly triggered a local Docker build",
    );

    const readyRes = await httpJson(`${commerceApiUrl}/ready`, { headers: { accept: "application/json" } });
    assert.equal(readyRes.status, 200);
    assert.equal(readyRes.json?.ok, true);

    const discRes = await httpJson(`${commerceApiUrl}/`, { headers: { accept: "application/json" } });
    assert.equal(discRes.status, 200);
    assert.equal(discRes.json?.apiVersion, API_VERSION);
    const runningCommerceVersion = discRes.json?.version ?? discRes.headers.get("x-archway-version");
    assert.equal(
      runningCommerceVersion,
      commerceImageTag,
      `Running Commerce image version (${runningCommerceVersion}) did not match pinned tag (${commerceImageTag})`,
    );

    const meRes = await httpJson(`${commerceApiUrl}/admin/v1/me`, {
      headers: { authorization: `Bearer ${ownerKey}`, accept: "application/json" },
    });
    assert.equal(meRes.status, 200);
    const commerceOrgId = meRes.json.orgId;

    const commercePgVerRes = await runAsync(
      "docker",
      [
        "compose",
        "-p",
        projectCommerce,
        "-f",
        "docker-compose.prebuilt.yml",
        "exec",
        "-T",
        "db",
        "psql",
        "-U",
        "postgres",
        "-d",
        "commerce",
        "-tAc",
        "SHOW server_version;",
      ],
      { cwd: commerceDir, env: commerceComposeEnv, timeout: 30_000 },
      signal,
    );
    assert.equal(commercePgVerRes.status, 0, `Commerce PG version query failed: ${commercePgVerRes.stderr}`);
    const commercePgVer = commercePgVerRes.stdout.trim();
    assert.ok(commercePgVer.startsWith("18."), `Expected Commerce PG 18, got ${commercePgVer}`);

    const storefrontGql = (query, variables = {}) =>
      gql(
        `${commerceApiUrl}/api/${API_VERSION}/graphql.json`,
        { "x-shopify-storefront-access-token": STOREFRONT_TOKEN },
        query,
        variables,
      );

    const adminGql = (query, variables = {}, extraHeaders = {}) =>
      gql(
        `${commerceApiUrl}/admin/api/${API_VERSION}/graphql.json`,
        { "x-shopify-access-token": ownerKey, ...extraHeaders },
        query,
        variables,
      );

    const GIFT_CARDS_QUERY = `query PreGiftCards($query: String!) {
      giftCards(first: 20, query: $query) {
        nodes {
          id
          lastCharacters
          maskedCode
          initialValue { amount currencyCode }
          balance { amount currencyCode }
          enabled
        }
      }
    }`;
    const GIFT_CARD_BY_ID_QUERY = `query GiftCardById($id: ID!) {
      giftCard(id: $id) {
        id
        lastCharacters
        maskedCode
        initialValue { amount currencyCode }
        balance { amount currencyCode }
        enabled
      }
    }`;

    const preGcGql = await adminGql(GIFT_CARDS_QUERY, { query: "2026" });
    const preGc = preGcGql.data.giftCards.nodes.find((c) => c.lastCharacters.toUpperCase() === "2026");
    assert.ok(preGc, "Seeded gift card ending in 2026 not found");
    const giftCardGid = preGc.id;
    const initialGcMinor = amountToMinor(preGc.balance.amount);
    assert.equal(initialGcMinor, 10000, `Expected initial GC balance 10000 minor, got ${initialGcMinor}`);
    assert.equal(preGc.balance.currencyCode, "CAD");

    const tCheckout = performance.now();
    const CATALOG_QUERY = `query Catalog($first: Int!) {
      shop { name paymentSettings { countryCode currencyCode } }
      products(first: $first) {
        nodes {
          id title handle
          variants(first: 5) {
            nodes { id title availableForSale price { amount currencyCode } }
          }
        }
      }
    }`;
    const catalog = (await storefrontGql(CATALOG_QUERY, { first: 20 })).data;
    const countryCode = catalog.shop.paymentSettings?.countryCode || "CA";
    const chosenVariant = catalog.products.nodes
      .flatMap((p) =>
        p.variants.nodes
          .filter((v) => v.availableForSale && Number(v.price.amount) > 0 && Number(v.price.amount) <= 85)
          .map((v) => ({ ...v, productTitle: p.title, numericPrice: Number(v.price.amount) })),
      )
      .sort((a, b) => a.numericPrice - b.numericPrice)[0];
    assert.ok(chosenVariant, "No available affordable demo variant found");

    const CART_FIELDS = `
      id checkoutUrl totalQuantity
      cost { subtotalAmount { amount currencyCode } totalAmount { amount currencyCode } }
      discountCodes { code applicable }
      appliedGiftCards { lastCharacters amountUsed { amount currencyCode } balance { amount currencyCode } }
    `;
    const c1 = (
      await storefrontGql(
        `mutation { cartCreate(input: {}) { cart { ${CART_FIELDS} } userErrors { field message } } }`,
      )
    ).data.cartCreate.cart;
    const cartId = c1.id;
    redactor.registerUrlSecrets(cartId);

    await storefrontGql(
      `mutation Add($cartId: ID!, $lines: [CartLineInput!]!) { cartLinesAdd(cartId: $cartId, lines: $lines) { cart { ${CART_FIELDS} } userErrors { field message } } }`,
      { cartId, lines: [{ merchandiseId: chosenVariant.id, quantity: 1 }] },
    );
    await storefrontGql(
      `mutation Disc($cartId: ID!, $codes: [String!]!) { cartDiscountCodesUpdate(cartId: $cartId, discountCodes: $codes) { cart { ${CART_FIELDS} } userErrors { field message } } }`,
      { cartId, codes: [DISCOUNT_CODE] },
    );
    await storefrontGql(
      `mutation GC($cartId: ID!, $codes: [String!]!) { cartGiftCardCodesUpdate(cartId: $cartId, giftCardCodes: $codes) { cart { ${CART_FIELDS} } userErrors { field message } } }`,
      { cartId, codes: [GIFT_CARD_CODE] },
    );
    const cFinal = (
      await storefrontGql(
        `mutation Buyer($cartId: ID!, $buyerIdentity: CartBuyerIdentityInput!) { cartBuyerIdentityUpdate(cartId: $cartId, buyerIdentity: $buyerIdentity) { cart { ${CART_FIELDS} } userErrors { field message } } }`,
        {
          cartId,
          buyerIdentity: {
            email: BUYER_EMAIL,
            countryCode,
            deliveryAddressPreferences: [
              {
                deliveryAddress: {
                  firstName: "Demo",
                  lastName: "Shopper",
                  address1: "150 Elgin St",
                  city: "Ottawa",
                  province: "ON",
                  country: "CA",
                  zip: "K2P 1L4",
                },
              },
            ],
          },
        },
      )
    ).data.cartBuyerIdentityUpdate.cart;
    redactor.registerUrlSecrets(cFinal.checkoutUrl);

    const checkoutOrigin = new URL(cFinal.checkoutUrl).origin;
    const reviewRes = await httpText(cFinal.checkoutUrl, {
      method: "GET",
      redirect: "manual",
      headers: { accept: "text/html" },
    });
    assert.equal(reviewRes.status, 200, `Checkout review GET failed: HTTP ${reviewRes.status}`);
    const reviewHtml = reviewRes.text;
    const confirmForm = parseReviewConfirmForm(reviewHtml, cFinal.checkoutUrl);
    if (confirmForm.fields.get("confirm_token")) {
      redactor.registerSecret(confirmForm.fields.get("confirm_token"));
    }

    throwIfAborted(signal);
    const confirmPostRes = await httpText(confirmForm.actionUrl.toString(), {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: checkoutOrigin,
        accept: "text/html",
      },
      body: confirmForm.fields.toString(),
      redirect: "manual",
    });
    assert.ok(
      confirmPostRes.status >= 300 && confirmPostRes.status < 400,
      `Expected 3xx redirect from checkout confirm POST, got HTTP ${confirmPostRes.status}`,
    );
    const thanksLoc = confirmPostRes.headers.get("location");
    assert.ok(thanksLoc, "Checkout confirm redirect missing Location header");
    const thanksUrl = new URL(thanksLoc, confirmForm.actionUrl).toString();
    redactor.registerUrlSecrets(thanksUrl);
    const thanksRes = await httpText(thanksUrl, { headers: { accept: "text/html" } });
    assert.equal(thanksRes.status, 200, `Thanks page GET failed: HTTP ${thanksRes.status}`);
    const thanksHtml = thanksRes.text;
    assert.ok(thanksHtml.includes("#1001"), "Thanks page did not confirm Order #1001");
    const checkoutElapsedS = Number(((performance.now() - tCheckout) / 1000).toFixed(3));

    const restOrderRes = await httpJson(
      `${commerceApiUrl}/admin/v1/orgs/${encodeURIComponent(commerceOrgId)}/orders/1001`,
      { headers: { authorization: `Bearer ${ownerKey}`, accept: "application/json" } },
    );
    assert.equal(restOrderRes.status, 200);
    const restOrder = restOrderRes.json.order;
    const rawOrderId = restOrder.legacyId ?? restOrder.id;
    const orderGid = String(rawOrderId).startsWith("gid://")
      ? String(rawOrderId)
      : `gid://shopify/Order/${rawOrderId}`;

    const ORDER_QUERY = `query OrderDetail($id: ID!) {
      order(id: $id) {
        id
        legacyResourceId
        name
        displayFinancialStatus
        displayFulfillmentStatus
        subtotalPriceSet { shopMoney { amount currencyCode } }
        totalDiscountsSet { shopMoney { amount currencyCode } }
        totalShippingPriceSet { shopMoney { amount currencyCode } }
        totalTaxSet { shopMoney { amount currencyCode } }
        totalPriceSet { shopMoney { amount currencyCode } }
        totalRefundedSet { shopMoney { amount currencyCode } }
        lineItems(first: 20) { nodes { id title variantTitle quantity } }
      }
    }`;

    const paidOrder = (await adminGql(ORDER_QUERY, { id: orderGid })).data.order;
    assert.equal(paidOrder.name, "#1001");
    assert.equal(paidOrder.id, "gid://shopify/Order/1000000000000001");
    assert.equal(paidOrder.displayFinancialStatus, "PAID");
    const orderTotalMinor = amountToMinor(paidOrder.totalPriceSet.shopMoney.amount);
    assert.equal(orderTotalMinor, 2750, `Expected Order #1001 total 2750 minor, got ${orderTotalMinor}`);
    assert.equal(paidOrder.totalPriceSet.shopMoney.currencyCode, "CAD");

    const postCheckoutGc = (await adminGql(GIFT_CARD_BY_ID_QUERY, { id: giftCardGid })).data.giftCard;
    const postCheckoutGcMinor = amountToMinor(postCheckoutGc.balance.amount);
    assert.equal(
      postCheckoutGcMinor,
      7250,
      `Expected post-checkout gift card balance 7250 minor, got ${postCheckoutGcMinor}`,
    );

    result.stage1_commerce_checkout = {
      quickstartElapsedS: qsRes.elapsedS,
      zeroLocalBuilds: true,
      postgresVersion: commercePgVer,
      readyHttpStatus: readyRes.status,
      discoveryVersion: discRes.json?.version ?? discRes.headers.get("x-archway-version"),
      discoveryApiVersion: discRes.json?.apiVersion,
      orgId: commerceOrgId,
      checkoutElapsedS,
      checkoutConfirmRedirectStatus: confirmPostRes.status,
      thanksHttpStatus: thanksRes.status,
      order: {
        name: paidOrder.name,
        gid: paidOrder.id,
        legacyResourceId: paidOrder.legacyResourceId,
        uuid: restOrder.id,
        displayFinancialStatus: paidOrder.displayFinancialStatus,
        displayFulfillmentStatus: paidOrder.displayFulfillmentStatus,
        subtotal: paidOrder.subtotalPriceSet?.shopMoney,
        discounts: paidOrder.totalDiscountsSet?.shopMoney,
        shipping: paidOrder.totalShippingPriceSet?.shopMoney,
        tax: paidOrder.totalTaxSet?.shopMoney,
        total: paidOrder.totalPriceSet?.shopMoney,
        totalMinor: orderTotalMinor,
        lineItems: paidOrder.lineItems.nodes,
      },
      giftCard: {
        gid: giftCardGid,
        maskedCode: preGc.maskedCode,
        initialBalance: preGc.balance,
        initialBalanceMinor: initialGcMinor,
        postCheckoutBalance: postCheckoutGc.balance,
        postCheckoutBalanceMinor: postCheckoutGcMinor,
        checkoutDeltaMinor: postCheckoutGcMinor - initialGcMinor,
      },
    };
    log(
      `[Stage 1] PASS: Commerce Order #1001 (${paidOrder.id}) PAID (${orderTotalMinor} minor CAD), GC ${initialGcMinor} -> ${postCheckoutGcMinor} minor.`,
    );

    // =======================================================================
    // STAGE 2: LIVE ARCHWAY CONNECTIONS (PG 18 FORCED RLS + API + WORKER)
    // =======================================================================
    log("[Stage 2] Booting live Archway Connections PostgreSQL 18 + API + Delivery Worker...");
    const tConn = performance.now();
    const connOwnerPass = randomBytes(18).toString("hex");
    const connRuntimePass = randomBytes(18).toString("hex");
    const connWorkerPass = randomBytes(18).toString("hex");
    const connAdminKey = randomBytes(24).toString("hex");
    const connSecretKey = randomBytes(32).toString("base64");
    const connWebhookSigningSecret = randomBytes(32).toString("hex");
    for (const s of [
      connOwnerPass,
      connRuntimePass,
      connWorkerPass,
      connAdminKey,
      connSecretKey,
      connWebhookSigningSecret,
    ]) {
      redactor.registerSecret(s);
    }

    const connectionsComposeYaml = `services:
  postgres:
    image: postgres:18-alpine
    environment:
      POSTGRES_USER: connections
      POSTGRES_PASSWORD: "${connOwnerPass}"
      POSTGRES_DB: connections
    ports:
      - "127.0.0.1:${connectionsPgPort}:5432"
    volumes:
      - connections-pg18-data:/var/lib/postgresql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -p 5432 -U connections -d connections"]
      interval: 1s
      timeout: 2s
      retries: 30
volumes:
  connections-pg18-data:
`;
    fs.writeFileSync(connectionsComposeFile, connectionsComposeYaml, { mode: 0o600 });
    connectionsComposeEnv = {
      ...process.env,
      ...(dockerHost ? { DOCKER_HOST: dockerHost } : {}),
    };
    connectionsPgStarted = true;
    const connPgUp = await runAsync(
      "docker",
      ["compose", "-p", projectConnections, "-f", connectionsComposeFile, "up", "-d", "--wait"],
      { env: connectionsComposeEnv, timeout: 120_000 },
      signal,
    );
    if (connPgUp.status !== 0) {
      throw new Error(`Connections PG18 failed to start: ${connPgUp.stderr}`);
    }

    const connOwnerDbUrl = `postgresql://connections:${connOwnerPass}@127.0.0.1:${connectionsPgPort}/connections`;
    const connRuntimeDbUrl = `postgresql://connections_runtime:${connRuntimePass}@127.0.0.1:${connectionsPgPort}/connections`;
    const connWorkerDbUrl = `postgresql://connections_worker:${connWorkerPass}@127.0.0.1:${connectionsPgPort}/connections`;

    const connInit = await runAsync(process.execPath, ["scripts/quickstart-db-init.mjs"], {
      cwd: connectionsDir,
      env: {
        ...process.env,
        DATABASE_URL: connOwnerDbUrl,
        CONNECTIONS_CDP_ENABLED: "1",
        CONNECTIONS_RUNTIME_PASSWORD: connRuntimePass,
        CONNECTIONS_WORKER_PASSWORD: connWorkerPass,
      },
      timeout: 120_000,
    }, signal);
    if (connInit.status !== 0) {
      throw new Error(`Connections db-init failed: ${redactor.redactText(connInit.stderr + connInit.stdout)}`);
    }

    const connPgMeta = await queryPg(
      connOwnerDbUrl,
      `SELECT
         current_setting('server_version') AS server_version,
         (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity AND c.relforcerowsecurity) AS forced_rls_tables,
         (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relkind = 'r') AS public_base_tables`,
    );
    const connRolesRes = await queryPg(
      connOwnerDbUrl,
      `SELECT rolname, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole,
              pg_has_role(rolname, 'connections_worker', 'MEMBER') AS is_worker_member
       FROM pg_roles WHERE rolname IN ('connections_runtime', 'connections_worker') ORDER BY rolname`,
    );
    const connPgVersion = connPgMeta.rows[0].server_version;
    const connForcedRlsTables = connPgMeta.rows[0].forced_rls_tables;
    assert.ok(connPgVersion.startsWith("18."), `Expected Connections PG 18, got ${connPgVersion}`);
    assert.ok(connForcedRlsTables >= 80, `Expected >=80 forced-RLS tables, got ${connForcedRlsTables}`);

    webhookSink = await startWebhookSink(webhookSinkPort);

    const connApiBaseUrl = `http://127.0.0.1:${connectionsApiPort}`;
    const connApiProc = spawnManaged(
      "connections-api",
      process.execPath,
      ["packages/server/src/main.ts"],
      {
        cwd: connectionsDir,
        env: {
          ...process.env,
          HOST: "127.0.0.1",
          PORT: String(connectionsApiPort),
          RUN_WORKER: "0",
          CONNECTIONS_MIGRATE: "0",
          CONNECTIONS_CDP_ENABLED: "1",
          DATABASE_URL: connRuntimeDbUrl,
          CONNECTIONS_ADMIN_KEY: connAdminKey,
          CONNECTIONS_SECRET_KEY: connSecretKey,
          CONNECTIONS_WEBHOOK_ALLOWED_ORIGINS: webhookSink.origin,
        },
      },
    );
    managedProcs.push(connApiProc);
    await connApiProc.waitForSpawn();
    const connHealth = await waitHealthy(`${connApiBaseUrl}/healthz`, "Connections API", 25_000, signal, connApiProc);

    const connAdminHeaders = {
      authorization: `Bearer ${connAdminKey}`,
      "content-type": "application/json",
    };

    const wsSlug = `commerce-proof-${runId}`;
    const wsRes = await httpJson(`${connApiBaseUrl}/admin/v1/workspaces`, {
      method: "POST",
      headers: connAdminHeaders,
      body: JSON.stringify({
        slug: wsSlug,
        name: "Live Multi-Engine Proof 1001",
        shop_domain: "mock-shop-proof.local",
      }),
    });
    assert.equal(wsRes.status, 201, `Create workspace failed: ${wsRes.text}`);
    const connWorkspaceId = wsRes.json.id;

    const srcRes = await httpJson(`${connApiBaseUrl}/admin/v1/workspaces/${wsSlug}/sources`, {
      method: "POST",
      headers: connAdminHeaders,
      body: JSON.stringify({
        kind: "http",
        name: "commerce-order-events",
        default_consent_scope: "unknown",
      }),
    });
    assert.equal(srcRes.status, 201, `Create source failed: ${srcRes.text}`);
    const connSourceId = srcRes.json.id;
    const connWriteKey = srcRes.json.write_key;
    redactor.registerSecret(connWriteKey);

    const destARes = await httpJson(`${connApiBaseUrl}/admin/v1/workspaces/${wsSlug}/destinations`, {
      method: "POST",
      headers: connAdminHeaders,
      body: JSON.stringify({
        type: "webhook",
        name: "fulfillment-analytics-hook",
        enabled: true,
        consent_category: "analytics",
        credential_ref: "proof",
        config: { url: webhookSink.destAUrl, mode: "single" },
      }),
    });
    assert.equal(destARes.status, 201, `Create Destination A failed: ${destARes.text}`);
    const destAId = destARes.json.id;

    const destBRes = await httpJson(`${connApiBaseUrl}/admin/v1/workspaces/${wsSlug}/destinations`, {
      method: "POST",
      headers: connAdminHeaders,
      body: JSON.stringify({
        type: "webhook",
        name: "marketing-ads-hook",
        enabled: true,
        consent_category: "marketing",
        credential_ref: "proof",
        config: { url: webhookSink.destBUrl, mode: "single" },
      }),
    });
    assert.equal(destBRes.status, 201, `Create Destination B failed: ${destBRes.text}`);
    const destBId = destBRes.json.id;

    const wsEnvPrefix = `CONNECTIONS_WS_${connWorkspaceId.toUpperCase().replaceAll("-", "_")}_PROOF`;
    const connWorkerProc = spawnManaged(
      "connections-worker",
      process.execPath,
      ["packages/server/src/worker-main.ts"],
      {
        cwd: connectionsDir,
        env: {
          ...process.env,
          CONNECTIONS_MIGRATE: "0",
          CONNECTIONS_CDP_ENABLED: "1",
          DATABASE_URL: connWorkerDbUrl,
          CONNECTIONS_ADMIN_KEY: connAdminKey,
          CONNECTIONS_SECRET_KEY: connSecretKey,
          CONNECTIONS_WEBHOOK_ALLOWED_ORIGINS: webhookSink.origin,
          WORKER_METRICS_HOST: "127.0.0.1",
          WORKER_METRICS_PORT: String(connectionsWorkerMetricsPort),
          POLL_MS: "100",
          [`${wsEnvPrefix}_WEBHOOK_SIGNING_SECRET`]: connWebhookSigningSecret,
        },
      },
    );
    managedProcs.push(connWorkerProc);
    await connWorkerProc.waitForSpawn();
    const workerHealth = await waitHealthy(
      `http://127.0.0.1:${connectionsWorkerMetricsPort}/healthz`,
      "Connections Worker",
      25_000,
      signal,
      connWorkerProc,
    );

    const orderEventId = `order_completed_1001_${randomBytes(4).toString("hex")}`;
    const eventOccurredAt = new Date().toISOString();
    const ingestRes = await httpJson(`${connApiBaseUrl}/v1/batch`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${connWriteKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        protocol_version: "archway.event.v1",
        sent_at: eventOccurredAt,
        events: [
          {
            protocol_version: "archway.event.v1",
            event_id: orderEventId,
            type: "track",
            event_name: "order.completed",
            occurred_at: eventOccurredAt,
            source: "server",
            identity: {
              instance_id: "iid_order_1001_demo",
              session_id: "sess_order_1001_demo",
              user_id: "cust_demo_shopper_1001",
            },
            consent: {
              scope: "marketing",
              analytics_storage: "granted",
              ad_storage: "granted",
              ad_user_data: "granted",
              ad_personalization: "granted",
              gpc: true,
            },
            context: {
              page_url: `http://127.0.0.1:${commercePort}/orders/thanks?fbclid=fb.1.1001.strip&gclid=gclid_strip`,
              click_ids: {
                ga: "GA1.1.1001.1700000001",
                fbclid: "fb.1.1001.gpc_must_strip",
                gclid: "gclid_1001_gpc_must_strip",
              },
            },
            properties: {
              order_id: paidOrder.name,
              order_gid: paidOrder.id,
              order_uuid: restOrder.id,
              currency: "CAD",
              value_minor: orderTotalMinor,
              subtotal_minor: amountToMinor(paidOrder.subtotalPriceSet.shopMoney.amount),
              discount_minor: amountToMinor(paidOrder.totalDiscountsSet.shopMoney.amount),
              shipping_minor: amountToMinor(paidOrder.totalShippingPriceSet.shopMoney.amount),
              coupon: DISCOUNT_CODE,
              items: paidOrder.lineItems.nodes.map((li) => ({
                item_id: li.id,
                name: `${li.title} (${li.variantTitle})`,
                quantity: li.quantity,
                price_minor: 2500,
              })),
            },
          },
        ],
      }),
    });
    assert.equal(ingestRes.status, 202, `Connections ingest failed: ${ingestRes.text}`);
    const ingestItem = ingestRes.json?.results?.[0];
    assert.equal(ingestItem?.status, "accepted", `Expected accepted ingest: ${ingestRes.text}`);
    assert.equal(
      ingestItem?.consent_scope,
      "analytics",
      `Expected GPC-capped consent_scope='analytics', got ${ingestItem?.consent_scope}`,
    );
    assert.equal(ingestItem?.routed?.[destAId], "pending");
    assert.equal(ingestItem?.routed?.[destBId], "blocked_consent");

    const delivDeadline = Date.now() + 15_000;
    while (Date.now() < delivDeadline && webhookSink.destA.length === 0) {
      await sleep(100, signal);
    }
    await sleep(1500, signal);

    assert.equal(
      webhookSink.destA.length,
      1,
      `Expected 1 HTTP delivery to Destination A, got ${webhookSink.destA.length}. Worker stderr:\n${connWorkerProc.getStderr()}`,
    );
    assert.equal(
      webhookSink.destB.length,
      0,
      `Expected 0 HTTP deliveries to Destination B (marketing/GPC blocked), got ${webhookSink.destB.length}`,
    );

    const destACapture = webhookSink.destA[0];
    const sigHeader = destACapture.headers["x-archway-signature"];
    assert.ok(typeof sigHeader === "string" && sigHeader.startsWith("t="), `Missing signature header: ${sigHeader}`);
    const sigCheck = verifyWebhookSignature(destACapture.rawBody, sigHeader, connWebhookSigningSecret);
    assert.equal(sigCheck.ok, true, `Webhook HMAC verification failed: ${JSON.stringify(sigCheck)}`);

    const deliveredEvent = destACapture.bodyJson?.event;
    assert.equal(deliveredEvent?.event_id, orderEventId);
    assert.equal(deliveredEvent?.event_name, "order_completed");
    assert.equal(deliveredEvent?.consent_scope, "analytics");
    assert.equal(deliveredEvent?.properties?.order_id, "#1001");
    assert.equal(deliveredEvent?.properties?.order_gid, "gid://shopify/Order/1000000000000001");
    assert.equal(deliveredEvent?.properties?.value_minor, 2750);
    assert.equal(deliveredEvent?.properties?.currency, "CAD");
    assert.equal(deliveredEvent?.context?.click_ids?.ga, "GA1.1.1001.1700000001");
    assert.equal(deliveredEvent?.context?.click_ids?.fbclid, undefined, "GPC consent gate failed to strip fbclid");
    assert.equal(deliveredEvent?.context?.click_ids?.gclid, undefined, "GPC consent gate failed to strip gclid");

    const pgDelivDeadline = Date.now() + 5_000;
    let pgDeliveries = [];
    while (Date.now() < pgDelivDeadline) {
      const r = await queryPg(
        connOwnerDbUrl,
        `SELECT d.id, d.destination_id, dst.name AS destination_name, dst.consent_category,
                d.event_id, d.status, d.attempts, d.last_error, d.delivered_at
         FROM deliveries d
         JOIN destinations dst ON dst.id = d.destination_id
         WHERE d.workspace_id = $1 AND d.event_id = $2
         ORDER BY dst.name`,
        [connWorkspaceId, orderEventId],
      );
      pgDeliveries = r.rows.map(normalizePgDeliveryRow);
      if (pgDeliveries.some((x) => x.destination_id === destAId && x.status === "delivered")) break;
      await sleep(100, signal);
    }

    const pgEvents = await queryPg(
      connOwnerDbUrl,
      `SELECT id, event_id, event_name, consent_scope, consent_stated, trust, received_at
       FROM events WHERE workspace_id = $1 AND event_id = $2`,
      [connWorkspaceId, orderEventId],
    );
    const pgLog = await queryPg(
      connOwnerDbUrl,
      `SELECT l.id, l.destination_id, dst.name AS destination_name, l.event_id,
              l.attempt, l.outcome, l.response_status, l.error, l.duration_ms
       FROM delivery_log l
       JOIN destinations dst ON dst.id = l.destination_id
       WHERE l.workspace_id = $1 AND l.event_id = $2
       ORDER BY l.id`,
      [connWorkspaceId, orderEventId],
    );

    const destAPgRow = pgDeliveries.find((r) => r.destination_id === destAId);
    const destBPgRow = pgDeliveries.find((r) => r.destination_id === destBId);
    assert.equal(destAPgRow?.status, "delivered");
    assert.equal(typeof destAPgRow?.delivered_at, "string", "Expected ISO-8601 string for delivered_at");
    assert.equal(destBPgRow?.status, "blocked_consent");
    assert.equal(destBPgRow?.delivered_at, null);

    const apiEventsRes = await httpJson(
      `${connApiBaseUrl}/admin/v1/workspaces/${wsSlug}/events?limit=10`,
      { headers: connAdminHeaders },
    );
    const apiDeliveriesRes = await httpJson(
      `${connApiBaseUrl}/admin/v1/workspaces/${wsSlug}/deliveries?limit=10`,
      { headers: connAdminHeaders },
    );
    const apiLogRes = await httpJson(
      `${connApiBaseUrl}/admin/v1/workspaces/${wsSlug}/log?limit=10`,
      { headers: connAdminHeaders },
    );
    assert.equal(apiEventsRes.status, 200);
    assert.equal(apiDeliveriesRes.status, 200);
    assert.equal(apiLogRes.status, 200);

    const apiEventsCount = countListResponse(apiEventsRes.json, "events", "items");
    const apiDeliveriesCount = countListResponse(apiDeliveriesRes.json, "deliveries", "items");
    const apiLogCount = countListResponse(apiLogRes.json, "entries", "log", "items");
    assert.ok(apiEventsCount >= 1, `Expected >=1 event from Connections Admin API, got ${apiEventsCount}`);
    assert.equal(apiDeliveriesCount, 2, `Expected 2 deliveries from Connections Admin API, got ${apiDeliveriesCount}`);
    assert.ok(apiLogCount >= 2, `Expected >=2 log entries from Connections Admin API, got ${apiLogCount}`);

    result.stage2_connections_routing = {
      elapsedS: Number(((performance.now() - tConn) / 1000).toFixed(3)),
      postgresVersion: connPgVersion,
      publicBaseTables: connPgMeta.rows[0].public_base_tables,
      forcedRlsTables: connForcedRlsTables,
      leastPrivilegeRoles: connRolesRes.rows,
      apiHealth: connHealth,
      workerHealth,
      workspace: { id: connWorkspaceId, slug: wsSlug },
      source: { id: connSourceId, kind: "http", name: "commerce-order-events" },
      destinations: {
        destinationA: {
          id: destAId,
          name: "fulfillment-analytics-hook",
          type: "webhook",
          consentCategory: "analytics",
          httpDeliveriesReceived: webhookSink.destA.length,
          hmacSignatureVerified: sigCheck.ok,
          deliveryIdHeader: destACapture.headers["x-archway-delivery-id"],
          deliveredOrderId: deliveredEvent.properties.order_id,
          deliveredOrderGid: deliveredEvent.properties.order_gid,
          deliveredValueMinor: deliveredEvent.properties.value_minor,
          deliveredCurrency: deliveredEvent.properties.currency,
          deliveredConsentScope: deliveredEvent.consent_scope,
          analyticsClickIdPreserved: deliveredEvent.context.click_ids.ga,
          marketingClickIdsStripped:
            deliveredEvent.context.click_ids.fbclid === undefined &&
            deliveredEvent.context.click_ids.gclid === undefined,
        },
        destinationB: {
          id: destBId,
          name: "marketing-ads-hook",
          type: "webhook",
          consentCategory: "marketing",
          httpDeliveriesReceived: webhookSink.destB.length,
          pgStatus: destBPgRow.status,
          pgLastError: destBPgRow.last_error,
        },
      },
      ingest: {
        httpStatus: ingestRes.status,
        inputEventName: "order.completed",
        canonicalEventName: pgEvents.rows[0].event_name,
        eventId: orderEventId,
        eventRowUuid: pgEvents.rows[0].id,
        submittedConsent: { scope: "marketing", gpc: true },
        enforcedConsentScope: ingestItem.consent_scope,
        routedDecisions: ingestItem.routed,
      },
      pg18Readback: {
        eventsRowCount: pgEvents.rows.length,
        deliveriesRows: pgDeliveries,
        deliveryLogRows: pgLog.rows,
      },
      httpAdminReadback: {
        eventsStatus: apiEventsRes.status,
        eventsCount: apiEventsCount,
        deliveriesStatus: apiDeliveriesRes.status,
        deliveriesCount: apiDeliveriesCount,
        logStatus: apiLogRes.status,
        logCount: apiLogCount,
      },
    };
    log(
      `[Stage 2] PASS: Connections PG18 (${connForcedRlsTables} forced-RLS tables) delivered Dest A (HTTP 200, HMAC valid, fbclid/gclid stripped) and blocked Dest B (blocked_consent, 0 HTTP).`,
    );

    // =======================================================================
    // STAGE 3: LIVE ARCHWAY ACTION LEDGER (PG 18 + SEPARATE-PRINCIPAL APPROVAL)
    // =======================================================================
    log("[Stage 3] Booting live Archway Action Ledger PG 18 + @archwayai/action-ledger-server...");
    const tAl = performance.now();
    const alOwnerPass = randomBytes(18).toString("hex");
    const alAppPass = randomBytes(18).toString("hex");
    const alAuthSecret = randomBytes(32).toString("hex");
    const alWarrantSecret = randomBytes(32).toString("hex");
    const alOperatorPass = `op-${randomBytes(16).toString("hex")}`;
    for (const s of [alOwnerPass, alAppPass, alAuthSecret, alWarrantSecret, alOperatorPass]) {
      redactor.registerSecret(s);
    }

    actionLedgerComposeEnv = {
      ...process.env,
      POSTGRES_PORT: String(actionLedgerPgPort),
      POSTGRES_USER: "archway",
      POSTGRES_DB: "archway_action_ledger",
      POSTGRES_PASSWORD: alOwnerPass,
      ACTION_LEDGER_APP_DB_ROLE: "al_app",
      ACTION_LEDGER_APP_DB_PASSWORD: alAppPass,
      ...(dockerHost ? { DOCKER_HOST: dockerHost } : {}),
    };
    actionLedgerPgStarted = true;
    const alPgUp = await runAsync(
      "docker",
      ["compose", "-p", projectActionLedger, "-f", "docker-compose.yml", "up", "-d", "--wait", "postgres"],
      { cwd: actionLedgerDir, env: actionLedgerComposeEnv, timeout: 120_000 },
      signal,
    );
    if (alPgUp.status !== 0) {
      throw new Error(`Action Ledger PG18 failed to start: ${redactor.redactText(alPgUp.stderr + alPgUp.stdout)}`);
    }
    const alDbInit = await runAsync(
      "docker",
      ["compose", "-p", projectActionLedger, "-f", "docker-compose.yml", "run", "--rm", "--no-deps", "db-init"],
      { cwd: actionLedgerDir, env: actionLedgerComposeEnv, timeout: 120_000 },
      signal,
    );
    if (alDbInit.status !== 0) {
      throw new Error(`Action Ledger db-init failed: ${redactor.redactText(alDbInit.stderr + alDbInit.stdout)}`);
    }

    const alOwnerDbUrl = `postgres://archway:${alOwnerPass}@127.0.0.1:${actionLedgerPgPort}/archway_action_ledger`;
    const alAppDbUrl = `postgres://al_app:${alAppPass}@127.0.0.1:${actionLedgerPgPort}/archway_action_ledger`;

    const alPgMeta = await queryPg(
      alOwnerDbUrl,
      `SELECT
         current_setting('server_version') AS server_version,
         (SELECT rolsuper FROM pg_roles WHERE rolname = 'al_app') AS al_app_super,
         (SELECT rolbypassrls FROM pg_roles WHERE rolname = 'al_app') AS al_app_bypassrls,
         has_table_privilege('al_app', 'public.al_receipts', 'SELECT') AS receipts_select,
         has_table_privilege('al_app', 'public.al_receipts', 'INSERT') AS receipts_insert,
         has_table_privilege('al_app', 'public.al_receipts', 'UPDATE') AS receipts_update,
         has_table_privilege('al_app', 'public.al_receipts', 'DELETE') AS receipts_delete`,
    );
    const alPgInfo = alPgMeta.rows[0];
    assert.ok(alPgInfo.server_version.startsWith("18."), `Expected Action Ledger PG 18, got ${alPgInfo.server_version}`);
    assert.equal(alPgInfo.al_app_super, false);
    assert.equal(alPgInfo.al_app_bypassrls, false);
    assert.equal(alPgInfo.receipts_select, true);
    assert.equal(alPgInfo.receipts_insert, true);
    assert.equal(alPgInfo.receipts_update, false, "al_app must NOT have UPDATE on append-only al_receipts");
    assert.equal(alPgInfo.receipts_delete, false, "al_app must NOT have DELETE on append-only al_receipts");

    const alOrigin = `http://127.0.0.1:${actionLedgerApiPort}`;
    const alSlug = `commerce-proof-org-${runId}`;
    const alOperatorEmail = "operator@archway.test";
    const alProc = spawnManaged(
      "action-ledger-server",
      process.execPath,
      ["packages/server/dist/bin.mjs"],
      {
        cwd: actionLedgerDir,
        env: {
          ...process.env,
          HOST: "127.0.0.1",
          PORT: String(actionLedgerApiPort),
          DATABASE_URL: alAppDbUrl,
          ACTION_LEDGER_SKIP_MIGRATIONS: "1",
          ACTION_LEDGER_AUTH_SECRET: alAuthSecret,
          ACTION_LEDGER_WARRANT_SECRET: alWarrantSecret,
          ACTION_LEDGER_ORIGIN: alOrigin,
          COCKPIT_ORIGIN: alOrigin,
          ACTION_LEDGER_BOOTSTRAP_ORG: alSlug,
          ACTION_LEDGER_BOOTSTRAP_ORG_NAME: "Commerce Proof Org",
          ACTION_LEDGER_BOOTSTRAP_EMAIL: alOperatorEmail,
          ACTION_LEDGER_BOOTSTRAP_PASSWORD: alOperatorPass,
          ACTION_LEDGER_BOOTSTRAP_NAME: "Separate-Principal Operator",
          ACTION_LEDGER_BOOTSTRAP_PRINT_KEY: "1",
        },
      },
    );
    managedProcs.push(alProc);
    await alProc.waitForSpawn();
    const alHealth = await waitHealthy(`${alOrigin}/health`, "Action Ledger API", 25_000, signal, alProc);

    const alStdout = alProc.getStdout();
    const alKeyMatch = /ACTION_LEDGER_API_KEY=(al_(?:dev|live)_\S+)/.exec(alStdout);
    const alOrgMatch = /bootstrapped org '[^']+' \((org_\S+)\).*agentId:\s*([^)\s]+)/.exec(alStdout);
    if (!alKeyMatch?.[1] || !alOrgMatch?.[1] || !alOrgMatch?.[2]) {
      throw new Error(
        `Could not parse Action Ledger bootstrap stdout:\n${redactor.redactText(alStdout)}\nSTDERR:\n${redactor.redactText(alProc.getStderr())}`,
      );
    }
    const alApiKey = alKeyMatch[1];
    const alOrgId = alOrgMatch[1];
    const alAgentId = alOrgMatch[2];
    redactor.registerSecret(alApiKey);

    const operatorSignInRes = await httpJson(`${alOrigin}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: alOrigin },
      body: JSON.stringify({ email: alOperatorEmail, password: alOperatorPass }),
    });
    assert.equal(operatorSignInRes.status, 200, `Operator sign-in failed: ${operatorSignInRes.text}`);
    const setCookies = operatorSignInRes.headers.getSetCookie();
    assert.ok(setCookies.length > 0, "Operator sign-in did not set Better Auth session cookie");
    const operatorCookie = setCookies.map((c) => c.split(";")[0]).join("; ");
    redactor.registerSecret(operatorCookie);
    for (const c of setCookies) {
      const val = c.split(";")[0]?.split("=")?.[1];
      if (val) redactor.registerSecret(val);
    }

    const operatorMeRes = await httpJson(`${alOrigin}/v1/me`, {
      headers: { cookie: operatorCookie },
    });
    assert.equal(operatorMeRes.status, 200);
    const operatorUserId = operatorMeRes.json.user.userId;

    const policyRes = await httpJson(`${alOrigin}/v1/orgs/${alOrgId}/policy`, {
      method: "PUT",
      headers: {
        cookie: operatorCookie,
        origin: alOrigin,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        rules: [
          {
            action: "commerce.order.refund",
            mode: "auto",
            maxAmountCents: 2000,
            dailyCapCents: 10000,
            description:
              "Auto-allow refunds <= 2000 minor units ($20.00); require separate-principal approval above 2000",
          },
          {
            action: "*",
            mode: "require_approval",
            description: "Fail-closed default for all other actions",
          },
        ],
      }),
    });
    assert.equal(policyRes.status, 200, `Policy update failed: ${policyRes.text}`);

    const refundIdempotencyKey = randomUUID();
    const shippingMinor = paidOrder.totalShippingPriceSet?.shopMoney
      ? amountToMinor(paidOrder.totalShippingPriceSet.shopMoney.amount)
      : 0;
    const refundGraphqlInput = {
      orderId: paidOrder.id,
      refundLineItems: paidOrder.lineItems.nodes.map((l) => ({
        lineItemId: l.id,
        quantity: l.quantity,
      })),
      ...(shippingMinor > 0 ? { shipping: { fullRefund: true } } : {}),
    };
    const proposalInput = {
      orderId: paidOrder.id,
      orderName: paidOrder.name,
      amountMinor: orderTotalMinor,
      currency: "CAD",
      idempotencyKey: refundIdempotencyKey,
      graphqlRefundInput: refundGraphqlInput,
    };

    const proposeRes = await httpJson(`${alOrigin}/v1/actions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${alApiKey}`,
        "content-type": "application/json",
        "idempotency-key": `refund-order-1001-${refundIdempotencyKey}`,
      },
      body: JSON.stringify({
        action: "commerce.order.refund",
        target: "order:1001",
        subject: BUYER_EMAIL,
        risk: "high",
        amountCents: orderTotalMinor,
        currency: "CAD",
        agentName: "commerce-refund-agent",
        summary: "Full refund CA$27.50 (2,750 minor CAD) for live Commerce Order #1001",
        rationale: "Live multi-engine governed refund proof exceeding 2,000 minor-unit auto cap.",
        input: proposalInput,
      }),
    });
    assert.equal(
      proposeRes.status,
      202,
      `Expected HTTP 202 pending_approval, got ${proposeRes.status}: ${proposeRes.text}`,
    );
    const proposedAction = proposeRes.json.action;
    assert.equal(proposedAction.status, "pending_approval");
    assert.equal(proposedAction.policyReason, "exceeds_max_amount_cap");
    assert.equal(proposeRes.json.warrant, undefined, "Pending approval must NOT issue a warrant");

    const expectedPayloadDigest = canonicalDigest(DIGEST_DOMAINS.actionPayload, {
      action: "commerce.order.refund",
      target: "order:1001",
      input: proposalInput,
      amountCents: orderTotalMinor,
      currency: "CAD",
    });
    assert.equal(
      proposedAction.payloadSha256,
      expectedPayloadDigest,
      "Action Ledger payloadSha256 did not match local RFC 8785 canonical SHA-256",
    );

    const selfApproveRes = await httpJson(
      `${alOrigin}/v1/orgs/${alOrgId}/actions/${proposedAction.id}/decide`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${alApiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          verdict: "approve",
          payloadSha256: proposedAction.payloadSha256,
        }),
      },
    );
    assert.equal(selfApproveRes.status, 403, `Expected 403 agent_not_allowed, got ${selfApproveRes.status}`);
    assert.equal(selfApproveRes.json?.code, "agent_not_allowed");

    const badDigestRes = await httpJson(
      `${alOrigin}/v1/orgs/${alOrgId}/actions/${proposedAction.id}/decide`,
      {
        method: "POST",
        headers: {
          cookie: operatorCookie,
          origin: alOrigin,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          verdict: "approve",
          payloadSha256: "f".repeat(64),
        }),
      },
    );
    assert.equal(badDigestRes.status, 409, `Expected 409 payload_digest_mismatch, got ${badDigestRes.status}`);
    assert.equal(badDigestRes.json?.code, "payload_digest_mismatch");

    const approveRes = await httpJson(
      `${alOrigin}/v1/orgs/${alOrgId}/actions/${proposedAction.id}/decide`,
      {
        method: "POST",
        headers: {
          cookie: operatorCookie,
          origin: alOrigin,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          verdict: "approve",
          payloadSha256: proposedAction.payloadSha256,
          note: "Separate-principal automated operator approval for live Order #1001 refund (CA$27.50 CAD).",
        }),
      },
    );
    assert.equal(approveRes.status, 200, `Separate-principal approval failed: ${approveRes.text}`);
    assert.equal(approveRes.json?.action?.status, "approved");

    const fetchApprovedRes = await httpJson(`${alOrigin}/v1/actions/${proposedAction.id}`, {
      headers: { authorization: `Bearer ${alApiKey}` },
    });
    assert.equal(fetchApprovedRes.status, 200);
    const warrantToken = fetchApprovedRes.json?.warrant;
    assert.ok(typeof warrantToken === "string" && warrantToken.startsWith("war_v1."), "Expected war_v1 warrant token");
    redactor.registerSecret(warrantToken);

    const offlineWarrantVerify = verifyWarrantToken(warrantToken, alWarrantSecret, {
      expectedOrgId: alOrgId,
      expectedActionId: proposedAction.id,
      expectedAgentId: alAgentId,
      expectedAction: "commerce.order.refund",
      expectedPayloadSha256: expectedPayloadDigest,
    });
    assert.equal(offlineWarrantVerify.ok, true, `Offline warrant verify failed: ${JSON.stringify(offlineWarrantVerify)}`);
    const warrantClaims = offlineWarrantVerify.claims;

    const preflightRes = await httpJson(`${alOrigin}/v1/warrants/verify`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${alApiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ warrant: warrantToken }),
    });
    assert.equal(preflightRes.status, 200, `Warrant pre-flight verify failed: ${preflightRes.text}`);
    assert.equal(preflightRes.json?.ok, true);
    assert.equal(preflightRes.json?.warrantId, warrantClaims.warrantId);
    assert.equal(preflightRes.json?.payloadSha256, expectedPayloadDigest);

    const concurrentVerifyRes = await httpJson(`${alOrigin}/v1/warrants/verify`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${alApiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ warrant: warrantToken }),
    });
    assert.equal(concurrentVerifyRes.status, 409);
    assert.equal(concurrentVerifyRes.json?.code, "warrant_already_executing");

    const stage3ElapsedS = Number(((performance.now() - tAl) / 1000).toFixed(3));
    log(
      `[Stage 3] PASS: Action Ledger paused pending_approval (202), blocked self-approve (403) and bad digest (409), approved via separate operator principal (200), issued war_v1 (${warrantClaims.warrantId}).`,
    );

    // =======================================================================
    // STAGE 4: GOVERNED REFUND ON LIVE COMMERCE + ATOMIC WARRANT CONSUME +
    //          REPLAY 409 PROOF + OFFLINE 7-LINK RECEIPT CHAIN VERIFICATION
    // =======================================================================
    throwIfAborted(signal);
    log(`[Stage 4] Executing governed refundCreate on live Commerce ${commerceRefLabel}...`);
    const tStage4 = performance.now();
    const REFUND_MUTATION = `mutation GovernedRefund($input: RefundInput!, $key: String!) {
      refundCreate(input: $input) @idempotent(key: $key) {
        refund {
          id
          totalRefundedSet { shopMoney { amount currencyCode } }
        }
        userErrors { field message }
      }
    }`;
    const refundGql = await adminGql(
      REFUND_MUTATION,
      { input: refundGraphqlInput, key: refundIdempotencyKey },
      { "idempotency-key": refundIdempotencyKey },
    );
    const refundPayload = refundGql.data.refundCreate;
    assert.deepEqual(refundPayload.userErrors, [], `Refund userErrors: ${JSON.stringify(refundPayload.userErrors)}`);
    const refundId = refundPayload.refund.id;
    const refundedAmount = refundPayload.refund.totalRefundedSet.shopMoney;
    const refundedMinor = amountToMinor(refundedAmount.amount);
    assert.equal(refundedMinor, 2750);
    assert.equal(refundedAmount.currencyCode, "CAD");

    const refundedOrder = (await adminGql(ORDER_QUERY, { id: orderGid })).data.order;
    assert.equal(refundedOrder.displayFinancialStatus, "REFUNDED");
    assert.equal(amountToMinor(refundedOrder.totalRefundedSet.shopMoney.amount), 2750);
    assert.equal(refundedOrder.totalRefundedSet.shopMoney.currencyCode, "CAD");

    const postRefundGc = (await adminGql(GIFT_CARD_BY_ID_QUERY, { id: giftCardGid })).data.giftCard;
    const postRefundGcMinor = amountToMinor(postRefundGc.balance.amount);
    assert.equal(
      postRefundGcMinor,
      initialGcMinor,
      `Expected restored gift card balance ${initialGcMinor}, got ${postRefundGcMinor}`,
    );

    const consumeRes = await httpJson(`${alOrigin}/v1/actions/${proposedAction.id}/complete`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${alApiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        warrant: warrantToken,
        outcome: "succeeded",
        providerRef: refundId,
        summary: "Order #1001 REFUNDED (27.50 CAD / 2750 minor); gift card restored to CA$100.00 (10000 minor)",
      }),
    });
    assert.equal(consumeRes.status, 200, `Warrant consume /complete failed: ${consumeRes.text}`);
    assert.equal(consumeRes.json?.action?.status, "succeeded");

    const replayConsumeRes = await httpJson(`${alOrigin}/v1/actions/${proposedAction.id}/complete`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${alApiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        warrant: warrantToken,
        outcome: "succeeded",
        providerRef: refundId,
        summary: "Replay attempt with already-consumed war_v1 warrant",
      }),
    });
    assert.equal(
      replayConsumeRes.status,
      409,
      `Expected HTTP 409 on warrant replay consume, got ${replayConsumeRes.status}: ${replayConsumeRes.text}`,
    );
    assert.equal(replayConsumeRes.json?.code, "warrant_already_consumed");

    const replayVerifyRes = await httpJson(`${alOrigin}/v1/warrants/verify`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${alApiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ warrant: warrantToken }),
    });
    assert.equal(replayVerifyRes.status, 409);
    assert.equal(replayVerifyRes.json?.code, "warrant_already_consumed");

    const outcomeRes = await httpJson(`${alOrigin}/v1/actions/${proposedAction.id}/outcome`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${alApiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        status: "positive",
        providerRef: refundId,
        summary: "Verified Commerce Order #1001 REFUNDED and gift card restored to 10,000 minor units CAD.",
        metrics: {
          orderName: "#1001",
          orderStatus: "REFUNDED",
          refundedMinor: 2750,
          currency: "CAD",
          giftCardInitialMinor: initialGcMinor,
          giftCardPostCheckoutMinor: postCheckoutGcMinor,
          giftCardRestoredMinor: postRefundGcMinor,
          exactBalanceRestored: true,
        },
      }),
    });
    assert.equal(outcomeRes.status, 200, `Outcome record failed: ${outcomeRes.text}`);

    const receiptsRes = await httpJson(`${alOrigin}/v1/receipts?verify=true&limit=200`, {
      headers: { authorization: `Bearer ${alApiKey}` },
    });
    assert.equal(receiptsRes.status, 200, `Receipt export failed: ${receiptsRes.text}`);
    const exportedReceipts = receiptsRes.json.receipts;
    const serverVerification = receiptsRes.json.verification;
    assert.equal(serverVerification?.ok, true, `Server receipt verification failed: ${JSON.stringify(serverVerification)}`);

    const offlineChain = verifyReceiptChain(exportedReceipts, { expectedOrgId: alOrgId });
    assert.equal(offlineChain.ok, true, `Offline verifyReceiptChain failed: ${JSON.stringify(offlineChain)}`);
    assert.equal(offlineChain.errors.length, 0);
    assert.equal(offlineChain.count, exportedReceipts.length);
    assert.equal(offlineChain.count, 7, `Expected 7 receipt links, got ${offlineChain.count}`);
    assert.equal(offlineChain.headSeq, 7);
    assert.equal(offlineChain.headHash, serverVerification.headHash);

    // Resolve exact action.approved (seq 4) vs action.warrant_issued (seq 5) from the verified chain
    const approvalReceipts = resolveApprovalReceipts(exportedReceipts, proposedAction.id);
    assert.equal(approvalReceipts.approvalReceiptSeq, 4);
    assert.equal(approvalReceipts.approvalReceiptVerb, "action.approved");
    assert.equal(approvalReceipts.warrantIssuedReceiptSeq, 5);
    assert.equal(approvalReceipts.warrantIssuedReceiptVerb, "action.warrant_issued");

    const alPgWarrant = await queryPg(
      alOwnerDbUrl,
      `SELECT id, action_id, payload_sha256, outcome, provider_ref, consumed_at IS NOT NULL AS consumed
       FROM al_warrants WHERE org_id = $1 AND id = $2`,
      [alOrgId, warrantClaims.warrantId],
    );
    const alPgReceiptsCount = await queryPg(
      alOwnerDbUrl,
      `SELECT count(*)::int AS total, min(seq)::int AS min_seq, max(seq)::int AS max_seq
       FROM al_receipts WHERE org_id = $1`,
      [alOrgId],
    );
    assert.equal(alPgWarrant.rows[0]?.consumed, true);
    assert.equal(alPgWarrant.rows[0]?.provider_ref, refundId);
    assert.equal(alPgReceiptsCount.rows[0]?.total, offlineChain.count);

    result.stage3_action_ledger_governance = {
      elapsedS: stage3ElapsedS,
      postgresVersion: alPgInfo.server_version,
      alAppLeastPrivilege: {
        rolsuper: alPgInfo.al_app_super,
        rolbypassrls: alPgInfo.al_app_bypassrls,
        alReceiptsPrivileges: {
          select: alPgInfo.receipts_select,
          insert: alPgInfo.receipts_insert,
          update: alPgInfo.receipts_update,
          delete: alPgInfo.receipts_delete,
        },
      },
      health: alHealth,
      orgId: alOrgId,
      orgSlug: alSlug,
      agentId: alAgentId,
      operatorUserId,
      operatorEmail: alOperatorEmail,
      policyVersion: policyRes.json?.policy?.version ?? 2,
      policyThresholdMinor: 2000,
      proposal: {
        httpStatus: proposeRes.status,
        actionId: proposedAction.id,
        action: proposedAction.action,
        target: proposedAction.target,
        amountCents: proposedAction.amountCents,
        currency: proposedAction.currency,
        status: proposedAction.status,
        policyReason: proposedAction.policyReason,
        warrantIssuedOnProposal: false,
        payloadSha256: proposedAction.payloadSha256,
        localRfc8785DigestMatches: proposedAction.payloadSha256 === expectedPayloadDigest,
        subjectRef: proposedAction.subjectRef,
      },
      antiSelfApprovalCheck: {
        httpStatus: selfApproveRes.status,
        code: selfApproveRes.json?.code,
      },
      tamperedDigestCheck: {
        httpStatus: badDigestRes.status,
        code: badDigestRes.json?.code,
      },
      operatorApproval: buildOperatorApprovalSummary({
        approveStatus: approveRes.status,
        actionStatus: approveRes.json?.action?.status,
        approvalReceipts,
        operatorUserId,
        agentId: alAgentId,
        operatorEmail: alOperatorEmail,
      }),
      warrant: {
        tokenPrefix: "war_v1",
        warrantId: warrantClaims.warrantId,
        actionId: warrantClaims.actionId,
        payloadSha256: warrantClaims.payloadSha256,
        issuedAt: warrantClaims.issuedAt,
        expiresAt: warrantClaims.expiresAt,
        offlineSignatureAndDigestVerified: offlineWarrantVerify.ok,
        preflightVerifyHttpStatus: preflightRes.status,
        concurrentVerifyReplayHttpStatus: concurrentVerifyRes.status,
        concurrentVerifyReplayCode: concurrentVerifyRes.json?.code,
      },
    };

    result.stage4_governed_refund_and_receipts = {
      elapsedS: Number(((performance.now() - tStage4) / 1000).toFixed(3)),
      commerceRefund: {
        idempotencyKey: refundIdempotencyKey,
        refundGid: refundId,
        userErrors: refundPayload.userErrors,
        refundedAmount,
        refundedMinor,
        orderAfterFinancialStatus: refundedOrder.displayFinancialStatus,
        orderAfterTotalRefunded: refundedOrder.totalRefundedSet.shopMoney,
        giftCardRestoredBalance: postRefundGc.balance,
        giftCardRestoredMinor: postRefundGcMinor,
        exactBalanceRestored: postRefundGcMinor === initialGcMinor,
        balanceRoundTripMinor: [initialGcMinor, postCheckoutGcMinor, postRefundGcMinor],
      },
      warrantConsumptionAndReplayProof: {
        firstConsumeHttpStatus: consumeRes.status,
        actionStatusAfterConsume: consumeRes.json?.action?.status,
        consumeReceiptId: consumeRes.json?.receipt?.id,
        consumeReceiptSeq: consumeRes.json?.receipt?.seq,
        replayConsumeHttpStatus: replayConsumeRes.status,
        replayConsumeCode: replayConsumeRes.json?.code,
        replayVerifyHttpStatus: replayVerifyRes.status,
        replayVerifyCode: replayVerifyRes.json?.code,
        outcomeRecordHttpStatus: outcomeRes.status,
        outcomeReceiptId: outcomeRes.json?.receipt?.id,
        outcomeReceiptSeq: outcomeRes.json?.receipt?.seq,
        pgWarrantRow: alPgWarrant.rows[0],
      },
      receiptChainVerification: {
        serverVerification,
        offlineVerification: {
          valid: offlineChain.ok,
          count: offlineChain.count,
          headSeq: offlineChain.headSeq,
          headHash: offlineChain.headHash,
          errorCount: offlineChain.errors.length,
          matchesServerHeadHash: offlineChain.headHash === serverVerification.headHash,
        },
        pg18ReceiptStats: alPgReceiptsCount.rows[0],
        chainSummary: exportedReceipts.map((r) => ({
          seq: r.seq,
          id: r.id,
          verb: r.verb,
          actorType: r.actorType,
          actionId: r.actionId,
          payloadSha256: r.payloadSha256,
          prevHash: r.prevHash,
          hash: r.hash,
        })),
      },
    };

    log(
      `[Stage 4] PASS: Order #1001 REFUNDED (${refundId}), GC restored to 10000 minor, consume=200 and replay=409 (${replayConsumeRes.json.code}), verifyReceiptChain valid=true (${offlineChain.count} gapless links).`,
    );
    result.ok = true;
  } catch (err) {
    result.error = redactor.redactText(err instanceof Error ? err.stack ?? err.message : String(err));
    if (!config.json) {
      console.error("[FAIL]", result.error);
    }
  } finally {
    log("[Teardown] Stopping temporary processes and removing Docker stacks, volumes, and temp files...");
    const procResults = [];
    for (const p of managedProcs.reverse()) {
      await p.stop();
      procResults.push({ name: p.name, exitCode: p.child.exitCode });
    }
    if (webhookSink) {
      await webhookSink.close();
    }

    const dockerDown = {};
    if (commerceStarted) {
      const r = runSync(
        "docker",
        [
          "compose",
          "-p",
          projectCommerce,
          "-f",
          "docker-compose.prebuilt.yml",
          "down",
          "-v",
          "--remove-orphans",
        ],
        { cwd: commerceDir, env: commerceComposeEnv ?? process.env, timeout: 120_000 },
      );
      dockerDown[projectCommerce] = { exitCode: r.status, elapsedS: r.elapsedS };
    }
    if (connectionsPgStarted) {
      const r = runSync(
        "docker",
        ["compose", "-p", projectConnections, "-f", connectionsComposeFile, "down", "-v", "--remove-orphans"],
        { env: connectionsComposeEnv ?? process.env, timeout: 120_000 },
      );
      dockerDown[projectConnections] = { exitCode: r.status, elapsedS: r.elapsedS };
    }
    if (actionLedgerPgStarted) {
      const r = runSync(
        "docker",
        ["compose", "-p", projectActionLedger, "-f", "docker-compose.yml", "down", "-v", "--remove-orphans"],
        { cwd: actionLedgerDir, env: actionLedgerComposeEnv ?? process.env, timeout: 120_000 },
      );
      dockerDown[projectActionLedger] = { exitCode: r.status, elapsedS: r.elapsedS };
    }

    const remaining = {};
    for (const proj of [projectCommerce, projectConnections, projectActionLedger]) {
      const cRes = runSync("docker", ["ps", "-a", "--filter", `label=com.docker.compose.project=${proj}`, "-q"]);
      const vRes = runSync("docker", ["volume", "ls", "--filter", `label=com.docker.compose.project=${proj}`, "-q"]);
      remaining[proj] = {
        containersExitCode: cRes.status,
        volumesExitCode: vRes.status,
        containers: cRes.status === 0 ? cRes.stdout.trim().split("\n").filter(Boolean) : [],
        volumes: vRes.status === 0 ? vRes.stdout.trim().split("\n").filter(Boolean) : [],
      };
    }

    const preCleanupEval = evaluateTeardown({
      dockerComposeDown: dockerDown,
      remainingByProject: remaining,
      workdirRemoved: false,
      keepWorkdir: true,
    });

    let workdirRemoved = false;
    // Preserve runScratchDir if --keep-workdir is set OR Docker cleanup failed so compose files remain available for retry.
    if (!config.keepWorkdir && preCleanupEval.dockerClean) {
      fs.rmSync(runScratchDir, { recursive: true, force: true });
      workdirRemoved = !fs.existsSync(runScratchDir);
    }

    const teardownEval = evaluateTeardown({
      dockerComposeDown: dockerDown,
      remainingByProject: remaining,
      workdirRemoved,
      keepWorkdir: config.keepWorkdir,
    });

    result.teardown = {
      complete: teardownEval.ok,
      issues: teardownEval.issues,
      processesStopped: procResults,
      dockerComposeDown: dockerDown,
      remainingByProject: remaining,
      workdirRemoved,
      workdirPreserved: !workdirRemoved,
    };
    if (!teardownEval.ok) {
      result.ok = false;
      const teardownSummary = `Teardown incomplete: ${teardownEval.issues.join("; ")}`;
      result.error = result.error ? `${result.error}\n${teardownSummary}` : teardownSummary;
    }
    result.totalElapsedS = Number(((performance.now() - tRunStart) / 1000).toFixed(3));
    result.finishedAtUtc = new Date().toISOString();
  }

  const sanitized = redactor.sanitizeValue(result);
  const serialized = `${JSON.stringify(sanitized, null, 2)}\n`;
  redactor.assertNoLeaks(serialized);

  if (config.outPath) {
    writeReceiptFile(config.outPath, serialized);
  }

  return { sanitized, serialized };
}

export function formatHumanSummary(result) {
  if (!result.ok) {
    return `Live multi-engine Growth OS proof FAILED after ${result.totalElapsedS}s: ${result.error ?? "unknown error"}`;
  }
  const s1 = result.stage1_commerce_checkout;
  const s2 = result.stage2_connections_routing;
  const s3 = result.stage3_action_ledger_governance;
  const s4 = result.stage4_governed_refund_and_receipts;
  return [
    "Growth OS live multi-engine proof PASSED",
    `  Elapsed:            ${result.totalElapsedS}s`,
    `  Commerce:           ${result.repos.commerce.ref} (${result.repos.commerce.commit.slice(0, 12)}) | PG ${s1.postgresVersion} | Order ${s1.order.name} PAID -> ${s4.commerceRefund.orderAfterFinancialStatus}`,
    `  Gift card balance:  ${s4.commerceRefund.balanceRoundTripMinor.join(" -> ")} minor CAD`,
    `  Connections:        ${result.repos.connections.ref} (${result.repos.connections.commit.slice(0, 12)}) | PG ${s2.postgresVersion} (${s2.forcedRlsTables} forced RLS tables) | analytics delivered (${s2.destinations.destinationA.httpDeliveriesReceived}), marketing blocked (${s2.destinations.destinationB.pgStatus})`,
    `  Action Ledger:      ${result.repos.actionLedger.ref} (${result.repos.actionLedger.commit.slice(0, 12)}) | PG ${s3.postgresVersion} | self-approve ${s3.antiSelfApprovalCheck.httpStatus}, bad-digest ${s3.tamperedDigestCheck.httpStatus}`,
    `  Operator approval:  ${s3.operatorApproval.approvalMode} (liveHumanReviewPerformed=${s3.operatorApproval.liveHumanReviewPerformed}) | ${s3.operatorApproval.approvalReceiptVerb} seq ${s3.operatorApproval.approvalReceiptSeq}, ${s3.operatorApproval.warrantIssuedReceiptVerb} seq ${s3.operatorApproval.warrantIssuedReceiptSeq}`,
    `  Warrant and chain:  consume ${s4.warrantConsumptionAndReplayProof.firstConsumeHttpStatus}, replay ${s4.warrantConsumptionAndReplayProof.replayConsumeHttpStatus} (${s4.warrantConsumptionAndReplayProof.replayConsumeCode}), offline verifyReceiptChain valid=${s4.receiptChainVerification.offlineVerification.valid} (${s4.receiptChainVerification.offlineVerification.count} links)`,
    `  Teardown:           workdirRemoved=${result.teardown.workdirRemoved}, remaining containers=${Object.values(result.teardown.remainingByProject).reduce((n, p) => n + p.containers.length, 0)}, volumes=${Object.values(result.teardown.remainingByProject).reduce((n, p) => n + p.volumes.length, 0)}`,
  ].join("\n");
}

async function main() {
  let config;
  try {
    config = parseCliArgs(process.argv.slice(2));
    if (config.help) {
      console.log(formatUsage());
      process.exit(0);
    }
    validateConfig(config);
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    console.error("Run with --help for usage.");
    process.exit(2);
  }

  const abortController = new AbortController();
  let receivedSignal = null;
  const onSignal = (sig) => {
    if (receivedSignal) {
      console.error(`\nReceived second ${sig}; exiting immediately.`);
      process.exit(sig === "SIGINT" ? 130 : 143);
    }
    receivedSignal = sig;
    if (!config.json) {
      console.error(`\nReceived ${sig}; cancelling run and awaiting full Docker/temp teardown...`);
    }
    abortController.abort(new Error(`Cancelled by ${sig}`));
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  try {
    const { sanitized, serialized } = await runLiveGrowthOsProof(config, { signal: abortController.signal });
    if (config.json) {
      process.stdout.write(serialized);
    } else {
      console.log(formatHumanSummary(sanitized));
      if (config.outPath) {
        console.log(`  Receipt JSON:       ${path.resolve(config.outPath)}`);
      }
    }
    if (receivedSignal) {
      process.exit(receivedSignal === "SIGINT" ? 130 : 143);
    }
    process.exit(sanitized.ok ? 0 : 1);
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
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
