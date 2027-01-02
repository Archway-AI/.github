import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_REFS,
  amountToMinor,
  buildOperatorApprovalSummary,
  countListResponse,
  createRedactor,
  evaluateTeardown,
  formatHumanSummary,
  normalizePgDeliveryRow,
  parseCliArgs,
  parseReviewConfirmForm,
  prepareRunScratchDir,
  resolveApprovalReceipts,
  resolveCommerceImageTag,
  runAsync,
  runBoundedPgQuery,
  spawnManaged,
  validateConfig,
  waitHealthy,
  writeReceiptFile,
} from "./run.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RUN_SCRIPT = path.join(__dirname, "run.mjs");

test("parseCliArgs applies v0.1.0-beta.13 defaults and parses all supported options", () => {
  const defaults = parseCliArgs([]);
  assert.equal(defaults.commerceRef, "v0.1.0-beta.13");
  assert.equal(defaults.connectionsRef, "main");
  assert.equal(defaults.actionLedgerRef, "main");
  assert.equal(defaults.json, false);
  assert.equal(defaults.outPath, null);
  assert.equal(defaults.keepWorkdir, false);
  assert.deepEqual(DEFAULT_REFS, {
    commerce: "v0.1.0-beta.13",
    connections: "main",
    actionLedger: "main",
  });

  const parsed = parseCliArgs([
    "--json",
    "--out",
    "/tmp/proof.json",
    "--commerce-ref",
    "v0.1.0-beta.13",
    "--connections-ref",
    "main",
    "--action-ledger-ref",
    "8c838830a417476269c61855a47d4ddba71b4bfd",
    "--keep-workdir",
  ]);
  assert.equal(parsed.json, true);
  assert.equal(parsed.outPath, "/tmp/proof.json");
  assert.equal(parsed.actionLedgerRef, "8c838830a417476269c61855a47d4ddba71b4bfd");
  assert.equal(parsed.keepWorkdir, true);
});

test("parseCliArgs rejects unknown flags and missing flag values", () => {
  assert.throws(() => parseCliArgs(["--unknown"]), /Unsupported flag: --unknown/);
  assert.throws(() => parseCliArgs(["--out"]), /Missing value for --out/);
  assert.throws(() => parseCliArgs(["--commerce-ref", "--json"]), /Missing value for --commerce-ref/);
});

test("validateConfig rejects unsafe git refs and nonexistent local checkout dirs", () => {
  const base = parseCliArgs([]);
  assert.doesNotThrow(() => validateConfig(base));

  assert.throws(
    () => validateConfig({ ...base, commerceRef: "-evil" }),
    /Invalid git ref for --commerce-ref/,
  );
  assert.throws(
    () => validateConfig({ ...base, connectionsRef: "main..bad" }),
    /Invalid git ref for --connections-ref/,
  );
  assert.throws(
    () => validateConfig({ ...base, actionLedgerRef: "main; rm -rf /" }),
    /Invalid git ref for --action-ledger-ref/,
  );
  assert.throws(
    () => validateConfig({ ...base, commerceDir: "/nonexistent/path/for/archway-commerce" }),
    /--commerce-dir directory does not exist/,
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "growth-os-live-test-"));
  try {
    assert.doesNotThrow(() => validateConfig({ ...base, commerceDir: tmpDir }));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("createRedactor serializes Date values as ISO strings and redacts secrets, tokens, and cart keys", () => {
  const redactor = createRedactor();
  const fakeOwnerKey = "cmk_testOwnerKeySecret987654321";
  const fakeAlKey = "al_dev_testActionLedgerKey987654321";
  const fakeWriteKey = "wk_testConnectionsWriteKey987654321";
  const fakeWarrant = "war_v1.eyJ3YXJyYW50SWQiOiJ3YXJfMSJ9.signaturePart123456";
  const fakeCartKey = "cartSecretKeyHex9876543210";
  const fakeConfirmToken = "confirmTokenSecretValue123456";
  const fakeCookie = "better-auth.session_token=sessionSecretValue987654321";
  const fakeDbUrl = "postgresql://al_app:superSecretDbPass@127.0.0.1:54329/archway_action_ledger";

  redactor.registerSecret("customRegisteredSecretValue");
  redactor.registerUrlSecrets(
    `http://127.0.0.1:4318/checkouts/cn/abc123?key=${fakeCartKey}&confirm_token=${fakeConfirmToken}`,
  );

  const deliveryTime = new Date("2027-01-02T04:30:15.123Z");
  const payload = {
    delivered_at: deliveryTime,
    nested: {
      ownerKey: fakeOwnerKey,
      alKey: fakeAlKey,
      writeKey: fakeWriteKey,
      warrant: fakeWarrant,
      cartGid: `gid://shopify/Cart/01900000-0000-7000-8000-000000000001?key=${fakeCartKey}`,
      checkoutUrl: `http://127.0.0.1:4318/checkouts/cn/abc123?key=${fakeCartKey}&confirm_token=${fakeConfirmToken}`,
      cookie: fakeCookie,
      dbUrl: fakeDbUrl,
      authHeader: "Bearer customRegisteredSecretValue",
      custom: "contains customRegisteredSecretValue inside string",
    },
  };

  const sanitized = redactor.sanitizeValue(payload);
  assert.equal(sanitized.delivered_at, "2027-01-02T04:30:15.123Z");
  assert.notDeepEqual(sanitized.delivered_at, {});

  const serialized = JSON.stringify(sanitized, null, 2);
  assert.doesNotThrow(() => redactor.assertNoLeaks(serialized));
  assert.ok(!serialized.includes(fakeOwnerKey));
  assert.ok(!serialized.includes(fakeAlKey));
  assert.ok(!serialized.includes(fakeWriteKey));
  assert.ok(!serialized.includes(fakeWarrant));
  assert.ok(!serialized.includes(fakeCartKey));
  assert.ok(!serialized.includes(fakeConfirmToken));
  assert.ok(!serialized.includes("sessionSecretValue987654321"));
  assert.ok(!serialized.includes("superSecretDbPass"));
  assert.ok(!serialized.includes("customRegisteredSecretValue"));

  // Fail closed when an unredacted secret or cart key reaches assertNoLeaks
  assert.throws(() => redactor.assertNoLeaks(JSON.stringify({ k: fakeOwnerKey })), /cmk_ owner key/);
  assert.throws(
    () => redactor.assertNoLeaks(JSON.stringify({ url: "http://127.0.0.1:4318/cart?key=unredactedKey123" })),
    /unredacted query key\/token/,
  );
  assert.throws(() => redactor.assertNoLeaks(JSON.stringify({ w: fakeWarrant })), /raw war_v1 warrant/);
});

test("normalizePgDeliveryRow converts Date delivered_at to ISO-8601 string and preserves null", () => {
  const delivered = normalizePgDeliveryRow({
    id: 1,
    status: "delivered",
    delivered_at: new Date("2027-01-02T05:00:00.000Z"),
  });
  assert.equal(delivered.delivered_at, "2027-01-02T05:00:00.000Z");

  const blocked = normalizePgDeliveryRow({
    id: 2,
    status: "blocked_consent",
    delivered_at: null,
  });
  assert.equal(blocked.delivered_at, null);
});

test("countListResponse counts top-level arrays and wrapped collection fields", () => {
  assert.equal(countListResponse([{ id: 1 }], "events", "items"), 1);
  assert.equal(countListResponse({ deliveries: [{ id: 1 }, { id: 2 }] }, "deliveries", "items"), 2);
  assert.equal(countListResponse({ entries: [{ id: 1 }] }, "entries", "log", "items"), 1);
  assert.equal(countListResponse(null, "events"), 0);
});

test("resolveApprovalReceipts maps approvalReceiptSeq to action.approved (seq 4), never action.warrant_issued (seq 5)", () => {
  const actionId = "act_01900000";
  const chain = [
    { seq: 1, id: "rcpt_1", verb: "policy.updated", actionId: null },
    { seq: 2, id: "rcpt_2", verb: "policy.updated", actionId: null },
    { seq: 3, id: "rcpt_3", verb: "action.proposed", actionId },
    { seq: 4, id: "rcpt_4", verb: "action.approved", actionId },
    { seq: 5, id: "rcpt_5", verb: "action.warrant_issued", actionId },
    { seq: 6, id: "rcpt_6", verb: "action.succeeded", actionId },
    { seq: 7, id: "rcpt_7", verb: "action.outcome_updated", actionId },
  ];

  const resolved = resolveApprovalReceipts(chain, actionId);
  assert.equal(resolved.approvalReceiptSeq, 4);
  assert.equal(resolved.approvalReceiptId, "rcpt_4");
  assert.equal(resolved.approvalReceiptVerb, "action.approved");
  assert.equal(resolved.warrantIssuedReceiptSeq, 5);
  assert.equal(resolved.warrantIssuedReceiptId, "rcpt_5");
  assert.equal(resolved.warrantIssuedReceiptVerb, "action.warrant_issued");

  const summary = buildOperatorApprovalSummary({
    approveStatus: 200,
    actionStatus: "approved",
    approvalReceipts: resolved,
    operatorUserId: "usr_operator_1",
    agentId: "agt_refund_1",
    operatorEmail: "operator@archway.test",
  });
  assert.equal(summary.approvalMode, "separate-principal-automated-operator");
  assert.equal(summary.liveHumanReviewPerformed, false);
  assert.equal(summary.distinctOperatorPrincipalVerified, true);
  assert.equal(summary.approvalReceiptSeq, 4);
  assert.equal(summary.warrantIssuedReceiptSeq, 5);

  assert.throws(
    () => resolveApprovalReceipts(chain.filter((r) => r.verb !== "action.approved"), actionId),
    /Missing action\.approved receipt/,
  );
  assert.throws(
    () =>
      resolveApprovalReceipts(
        [
          { seq: 5, id: "rcpt_5", verb: "action.approved", actionId },
          { seq: 4, id: "rcpt_4", verb: "action.warrant_issued", actionId },
        ],
        actionId,
      ),
    /Expected action\.approved \(seq 5\) before action\.warrant_issued \(seq 4\)/,
  );
});

test("amountToMinor and parseReviewConfirmForm handle valid and invalid inputs", () => {
  assert.equal(amountToMinor("27.50"), 2750);
  assert.equal(amountToMinor("100.0"), 10000);
  assert.equal(amountToMinor("0"), 0);
  assert.equal(amountToMinor("-12.34"), -1234);
  assert.throws(() => amountToMinor("27.505"), /Cannot parse minor units/);

  const html = `
    <html><body>
      <form id="zero-due-confirm-form" method="post" action="/checkouts/cn/abc/confirm?step=review&amp;lang=en">
        <input type="hidden" name="confirm_token" value="tok_&quot;123&quot;" />
      </form>
    </body></html>
  `;
  const form = parseReviewConfirmForm(html, "http://127.0.0.1:4318/checkouts/cn/abc");
  assert.equal(form.actionUrl.toString(), "http://127.0.0.1:4318/checkouts/cn/abc/confirm?step=review&lang=en");
  assert.equal(form.fields.get("confirm_token"), 'tok_"123"');

  assert.throws(
    () => parseReviewConfirmForm("<html><body>No form</body></html>", "http://127.0.0.1:4318/"),
    /did not contain POST confirm_token form/,
  );
});

test("formatHumanSummary renders concise report for both passing and failing runs", () => {
  const passText = formatHumanSummary({
    ok: true,
    totalElapsedS: 42.1,
    repos: {
      commerce: { ref: "v0.1.0-beta.13", commit: "d5af8ec64f339b98525c063280c0ebef8d19c155" },
      connections: { ref: "main", commit: "06171d84ee448befa593bf8d363445238b74df28" },
      actionLedger: { ref: "main", commit: "8c838830a417476269c61855a47d4ddba71b4bfd" },
    },
    stage1_commerce_checkout: { postgresVersion: "18.1", order: { name: "#1001" } },
    stage2_connections_routing: {
      postgresVersion: "18.1",
      forcedRlsTables: 82,
      destinations: {
        destinationA: { httpDeliveriesReceived: 1 },
        destinationB: { pgStatus: "blocked_consent" },
      },
    },
    stage3_action_ledger_governance: {
      postgresVersion: "18.1",
      antiSelfApprovalCheck: { httpStatus: 403 },
      tamperedDigestCheck: { httpStatus: 409 },
      operatorApproval: {
        approvalMode: "separate-principal-automated-operator",
        liveHumanReviewPerformed: false,
        approvalReceiptVerb: "action.approved",
        approvalReceiptSeq: 4,
        warrantIssuedReceiptVerb: "action.warrant_issued",
        warrantIssuedReceiptSeq: 5,
      },
    },
    stage4_governed_refund_and_receipts: {
      commerceRefund: {
        orderAfterFinancialStatus: "REFUNDED",
        balanceRoundTripMinor: [10000, 7250, 10000],
      },
      warrantConsumptionAndReplayProof: {
        firstConsumeHttpStatus: 200,
        replayConsumeHttpStatus: 409,
        replayConsumeCode: "warrant_already_consumed",
      },
      receiptChainVerification: {
        offlineVerification: { valid: true, count: 7 },
      },
    },
    teardown: {
      workdirRemoved: true,
      remainingByProject: {
        a: { containers: [], volumes: [] },
      },
    },
  });
  assert.match(passText, /PASSED/);
  assert.match(passText, /action\.approved seq 4/);
  assert.match(passText, /separate-principal-automated-operator/);

  const failText = formatHumanSummary({ ok: false, totalElapsedS: 1.5, error: "docker unavailable" });
  assert.match(failText, /FAILED/);
  assert.match(failText, /docker unavailable/);
});

test("CLI --help exits 0 and invalid flags exit non-zero without touching Docker", () => {
  const helpOut = execFileSync(process.execPath, [RUN_SCRIPT, "--help"], { encoding: "utf8" });
  assert.match(helpOut, /Usage: node demos\/growth-os-live\/run\.mjs/);
  assert.match(helpOut, /v0\.1\.0-beta\.13/);

  const badRun = spawnSync(process.execPath, [RUN_SCRIPT, "--bogus-flag"], { encoding: "utf8" });
  assert.equal(badRun.status, 2);
  assert.match(badRun.stderr, /Unsupported flag: --bogus-flag/);
});

test("resolveCommerceImageTag pins release tags and rejects branch/SHA refs without explicit override", () => {
  assert.equal(resolveCommerceImageTag("v0.1.0-beta.13"), "0.1.0-beta.13");
  assert.equal(resolveCommerceImageTag("v1.2.3"), "1.2.3");
  assert.throws(() => resolveCommerceImageTag("main"), /must be a semver release tag/);
  assert.throws(
    () => resolveCommerceImageTag("d5af8ec64f339b98525c063280c0ebef8d19c155"),
    /must be a semver release tag/,
  );
  assert.equal(resolveCommerceImageTag("main", "0.1.0-beta.13"), "0.1.0-beta.13");
  assert.throws(() => resolveCommerceImageTag("v0.1.0-beta.13", "-bad tag"), /Invalid --commerce-image-tag/);
});

test("prepareRunScratchDir isolates each run in a unique child directory inside --work-dir", () => {
  const callerWorkDir = fs.mkdtempSync(path.join(os.tmpdir(), "caller-work-dir-"));
  const preExistingCommerce = path.join(callerWorkDir, "commerce");
  fs.mkdirSync(preExistingCommerce);
  fs.writeFileSync(path.join(preExistingCommerce, "keep.txt"), "caller-data", "utf8");

  try {
    const scratch = prepareRunScratchDir(callerWorkDir);
    assert.notEqual(scratch, callerWorkDir);
    assert.equal(path.dirname(scratch), callerWorkDir);
    fs.rmSync(scratch, { recursive: true, force: true });
    assert.equal(fs.readFileSync(path.join(preExistingCommerce, "keep.txt"), "utf8"), "caller-data");
  } finally {
    fs.rmSync(callerWorkDir, { recursive: true, force: true });
  }
});

test("evaluateTeardown fails when compose down, Docker inventory, leftover resources, or workdir removal fails", () => {
  const clean = evaluateTeardown({
    dockerComposeDown: { p1: { exitCode: 0 } },
    remainingByProject: { p1: { containersExitCode: 0, volumesExitCode: 0, containers: [], volumes: [] } },
    workdirRemoved: true,
    keepWorkdir: false,
  });
  assert.equal(clean.ok, true);
  assert.equal(clean.dockerClean, true);

  const downFailed = evaluateTeardown({
    dockerComposeDown: { p1: { exitCode: 1 } },
    remainingByProject: { p1: { containersExitCode: 0, volumesExitCode: 0, containers: [], volumes: [] } },
    workdirRemoved: false,
    keepWorkdir: false,
  });
  assert.equal(downFailed.ok, false);
  assert.equal(downFailed.dockerClean, false);

  const inventoryFailed = evaluateTeardown({
    dockerComposeDown: { p1: { exitCode: 0 } },
    remainingByProject: { p1: { containersExitCode: 1, volumesExitCode: 0, containers: [], volumes: [] } },
    workdirRemoved: false,
    keepWorkdir: false,
  });
  assert.equal(inventoryFailed.ok, false);
  assert.match(inventoryFailed.issues[0], /docker ps inventory failed/);

  const leftoverVolume = evaluateTeardown({
    dockerComposeDown: { p1: { exitCode: 0 } },
    remainingByProject: { p1: { containersExitCode: 0, volumesExitCode: 0, containers: [], volumes: ["vol_1"] } },
    workdirRemoved: false,
    keepWorkdir: false,
  });
  assert.equal(leftoverVolume.ok, false);
  assert.match(leftoverVolume.issues[0], /1 volume\(s\) remained/);
});

test("waitHealthy bounds stalled HTTP requests to the configured deadline", async () => {
  const sockets = new Set();
  const hungServer = http.createServer((req, res) => {
    sockets.add(req.socket);
    // Intentionally never respond to verify per-request abort bounding.
  });
  await new Promise((resolve) => hungServer.listen(0, "127.0.0.1", resolve));
  const { port } = hungServer.address();

  const t0 = performance.now();
  try {
    await assert.rejects(
      () => waitHealthy(`http://127.0.0.1:${port}/healthz`, "Hung service", 250),
      /did not become healthy within 250ms/,
    );
    const elapsed = performance.now() - t0;
    assert.ok(elapsed < 1500, `Expected waitHealthy to abort promptly, took ${elapsed}ms`);
  } finally {
    for (const s of sockets) s.destroy();
    await new Promise((resolve) => hungServer.close(resolve));
  }
});

test("writeReceiptFile enforces 0600 permissions even when overwriting an existing 0644 file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "growth-os-receipt-mode-"));
  const filePath = path.join(dir, "receipt.json");
  try {
    fs.writeFileSync(filePath, "old", { mode: 0o644 });
    fs.chmodSync(filePath, 0o644);
    writeReceiptFile(filePath, '{"ok":true}\n');
    assert.equal(fs.readFileSync(filePath, "utf8"), '{"ok":true}\n');
    if (process.platform !== "win32") {
      assert.equal(fs.statSync(filePath).mode & 0o777, 0o600);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("runAsync terminates child process tree promptly on abort without hanging on inherited stdio", async () => {
  const ac = new AbortController();
  const t0 = performance.now();
  setTimeout(() => ac.abort(new Error("Cancelled by test")), 150);

  await assert.rejects(
    () => runAsync("sh", ["-c", "sleep 30 & wait"], { timeout: 10_000 }, ac.signal),
    /Cancelled by test/,
  );
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 4000, `Expected runAsync to abort and reap subprocess tree promptly, took ${elapsed}ms`);
});

test("spawnManaged handles child launch errors cleanly so caller teardown still runs", async () => {
  const proc = spawnManaged("missing-service", "__nonexistent_archway_binary_for_test__", []);
  await assert.rejects(() => proc.waitForSpawn(), /Failed to start missing-service/);
  assert.throws(() => proc.assertRunning(), /Failed to start missing-service/);
  await assert.doesNotReject(() => proc.stop());
});

test("runBoundedPgQuery aborts hung queries on shutdown signal and timeout while closing client", async () => {
  let endCalls = 0;
  let streamDestroyed = false;

  class HungClient {
    constructor() {
      this.connection = {
        stream: {
          destroy() {
            streamDestroyed = true;
          },
        },
      };
    }
    on() {}
    connect() {
      return new Promise(() => {});
    }
    query() {
      return new Promise(() => {});
    }
    async end() {
      endCalls += 1;
    }
  }

  const ac = new AbortController();
  setTimeout(() => ac.abort(new Error("Cancelled by SIGINT")), 50);
  await assert.rejects(
    () => runBoundedPgQuery(HungClient, "postgres://test", "SELECT 1", [], { signal: ac.signal, timeoutMs: 5000 }),
    /Cancelled by SIGINT/,
  );
  assert.equal(streamDestroyed, true);
  assert.ok(endCalls >= 1);

  await assert.rejects(
    () => runBoundedPgQuery(HungClient, "postgres://test", "SELECT 1", [], { timeoutMs: 120 }),
    /PostgreSQL operation timed out after 120ms/,
  );
});
