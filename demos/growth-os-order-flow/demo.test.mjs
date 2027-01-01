import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  DIGEST_DOMAINS,
  canonicalDigest,
  canonicalize,
  probeLiveHealth,
  runOrderFlowDemo,
  startReferenceStack,
  verifyReceiptChain,
} from "./demo.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO_SCRIPT = path.join(__dirname, "demo.mjs");

test("full 4-stage self-contained order flow verifies pricing, consent, approval, replay rejection, and receipt chain", async () => {
  const result = await runOrderFlowDemo({ mode: "self-contained" });

  assert.equal(result.mode, "self-contained");

  // Stage 1: Commerce minor-unit pricing and Admin GraphQL readback
  assert.equal(result.commerce.confirmedOrder.subtotalCents, 7900);
  assert.equal(result.commerce.confirmedOrder.giftCardAppliedCents, 7900);
  assert.equal(result.commerce.confirmedOrder.amountDueCents, 0);
  assert.equal(result.commerce.adminOrder.id, result.commerce.confirmedOrder.id);
  assert.equal(result.commerce.adminOrder.displayFinancialStatus, "PAID");
  assert.equal(result.commerce.adminOrder.totalPriceSet.shopMoney.amount, "79.00");

  // Stage 2: Connections consent routing (analytics delivered, marketing withheld)
  assert.equal(result.connections.protocol_version, "archway.event.v1");
  assert.equal(result.connections.effective_consent_scope, "analytics");
  const analyticsDest = result.connections.deliveries.find((d) => d.destination === "warehouse_clickhouse");
  const marketingDest = result.connections.deliveries.find((d) => d.destination === "meta_capi");
  assert.equal(analyticsDest?.status, "delivered");
  assert.deepEqual(analyticsDest?.keptClickIds, ["ga"]);
  assert.deepEqual(analyticsDest?.strippedClickIds, ["fbclid", "gclid"]);
  assert.equal(marketingDest?.status, "withheld");
  assert.equal(marketingDest?.reason, "missing_marketing_consent");

  // Stage 3: Flows durable workflow pauses for approval then completes after warrant
  assert.equal(result.flows.pausedRun.status, "awaiting_human_approval");
  assert.equal(result.flows.pausedRun.requiresApproval, true);
  assert.equal(result.flows.completedRun.status, "completed");

  // Stage 4: Action Ledger single-use war_v1 warrant, replay rejection, and valid offline receipt chain
  assert.match(result.ledger.warrant.token, /^war_v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.equal(result.ledger.replayAttempt.httpStatus, 409);
  assert.equal(result.ledger.replayAttempt.rejected, true);
  assert.equal(result.ledger.replayAttempt.code, "warrant_already_consumed");
  assert.equal(result.ledger.receipts.length, 4);
  assert.deepEqual(
    result.ledger.receipts.map((r) => r.verb),
    ["action.proposed", "action.approved", "action.warrant_issued", "action.succeeded"],
  );
  assert.equal(result.ledger.receiptChain.ok, true);
  assert.equal(result.ledger.receiptChain.errors.length, 0);
});

test("offline receipt chain verifier detects single-byte tampering in body, envelope hash, or chain linkage", async () => {
  const result = await runOrderFlowDemo({ mode: "self-contained" });
  const original = result.ledger.receipts;

  // Baseline chain passes offline
  assert.equal(verifyReceiptChain(original).ok, true);

  // Tamper one integer field inside receipt #1 body (7900 -> 7901)
  const mutatedBody = structuredClone(original);
  mutatedBody[0].body.amountCents = 7901;
  const bodyCheck = verifyReceiptChain(mutatedBody);
  assert.equal(bodyCheck.ok, false);
  assert.ok(bodyCheck.errors.some((e) => e.reason === "body_digest_mismatch"));

  // Tamper one hex character in receipt #2 hash (breaks both #2 envelope and #3 prevHash linkage)
  const mutatedHash = structuredClone(original);
  const lastChar = mutatedHash[1].hash.at(-1);
  mutatedHash[1].hash = mutatedHash[1].hash.slice(0, -1) + (lastChar === "0" ? "1" : "0");
  const hashCheck = verifyReceiptChain(mutatedHash);
  assert.equal(hashCheck.ok, false);
  assert.ok(hashCheck.errors.some((e) => e.seq === 2 && e.reason === "envelope_hash_mismatch"));
  assert.ok(hashCheck.errors.some((e) => e.seq === 3 && e.reason === "prev_hash_mismatch"));

  // Drop receipt #2 to create a sequence gap
  const droppedMiddle = [original[0], original[2], original[3]];
  const gapCheck = verifyReceiptChain(droppedMiddle);
  assert.equal(gapCheck.ok, false);
  assert.ok(gapCheck.errors.some((e) => e.reason === "seq_gap:expected_2"));
});

test("RFC 8785 canonical digest is key-order independent and domain separated", () => {
  const a = { z: 1, a: { d: "x", b: 2 } };
  const b = { a: { b: 2, d: "x" }, z: 1 };
  assert.equal(canonicalize(a), canonicalize(b));
  assert.equal(
    canonicalDigest(DIGEST_DOMAINS.actionPayload, a),
    canonicalDigest(DIGEST_DOMAINS.actionPayload, b),
  );
  assert.notEqual(
    canonicalDigest(DIGEST_DOMAINS.actionPayload, a),
    canonicalDigest(DIGEST_DOMAINS.receiptBody, a),
  );
});

test("live mode fails closed when any configured service fails its health probe", async () => {
  const unhealthyServer = http.createServer((_req, res) => {
    res.writeHead(503, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: false }));
  });
  await new Promise((resolve) => unhealthyServer.listen(0, "127.0.0.1", resolve));
  const { port } = unhealthyServer.address();
  const badUrl = `http://127.0.0.1:${port}`;

  try {
    const health = await probeLiveHealth(
      { commerce: badUrl, connections: badUrl, flows: badUrl, ledger: badUrl },
      1000,
    );
    assert.equal(health.ok, false);
    assert.equal(health.checks.length, 4);
    assert.ok(health.checks.every((c) => c.status === 503));

    await assert.rejects(
      () =>
        runOrderFlowDemo({
          mode: "live",
          urls: { commerce: badUrl, connections: badUrl, flows: badUrl, ledger: badUrl },
          healthTimeoutMs: 1000,
        }),
      (err) => err.code === "LIVE_HEALTH_FAILED",
    );
  } finally {
    await new Promise((resolve) => unhealthyServer.close(resolve));
  }
});

test("live mode succeeds end-to-end when all four endpoints pass health probes", async () => {
  const stack = await startReferenceStack();
  try {
    const result = await runOrderFlowDemo({
      mode: "live",
      urls: stack.urls,
      healthTimeoutMs: 2000,
    });
    assert.equal(result.mode, "live");
    assert.equal(result.ledger.receiptChain.ok, true);
    assert.equal(result.ledger.replayAttempt.rejected, true);
  } finally {
    await stack.close();
  }
});

test("CLI runs in self-contained mode and emits valid JSON under --json", () => {
  const stdout = execFileSync(process.execPath, [DEMO_SCRIPT, "--self-contained", "--json"], {
    encoding: "utf8",
  });
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.mode, "self-contained");
  assert.equal(parsed.commerce.confirmedOrder.amountDueCents, 0);
  assert.equal(parsed.ledger.receiptChain.ok, true);
  assert.equal(parsed.ledger.replayAttempt.rejected, true);
});
