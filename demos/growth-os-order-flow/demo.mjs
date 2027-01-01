#!/usr/bin/env node
/**
 * One Order Through the Growth OS (Commerce -> Connections -> Flows -> Action Ledger).
 * Zero external dependencies. Requires Node 24+.
 *
 * Modes:
 *   --self-contained (default): starts four local loopback HTTP servers on ephemeral ports
 *                               implementing the wire contracts with zero Docker or credentials.
 *   --live:                     probes and targets running Docker Compose stacks via
 *                               COMMERCE_URL, CONNECTIONS_URL, FLOWS_URL, and LEDGER_URL.
 */

import http from "node:http";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { pathToFileURL } from "node:url";

export const DIGEST_DOMAINS = Object.freeze({
  actionPayload: "action_ledger.action_payload.v1",
  receiptBody: "action_ledger.receipt_body.v1",
  receiptEnvelope: "action_ledger.receipt_envelope.v1",
});

export const GENESIS_PREV_HASH = "0".repeat(64);
const NUL_BYTE = Buffer.from([0x00]);
const DIGEST_RE = /^[0-9a-f]{64}$/;
const WARRANT_PREFIX = "war_v1";

const MARKETING_CLICK_ID_KEYS = new Set([
  "gclid",
  "gbraid",
  "wbraid",
  "fbclid",
  "fbp",
  "fbc",
  "ttclid",
  "msclkid",
  "gcl_aw",
  "ttp",
  "sclid",
  "sccid",
  "epik",
  "rdt_cid",
  "twclid",
  "kx",
  "aleid",
  "alart",
]);

const ANALYTICS_CLICK_ID_KEYS = new Set(["ga"]);

function compareUtf16(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function canonicalize(value, ancestors = new Set()) {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) throw new RangeError(`Non-finite number: ${value}`);
      if (Object.is(value, -0)) throw new RangeError("Negative zero is not allowed in canonical JSON");
      if (Math.abs(value) > Number.MAX_SAFE_INTEGER) {
        throw new RangeError(`Unsafe integer: ${value}`);
      }
      return String(value);
    case "string":
      if (!value.isWellFormed()) throw new RangeError("Unpaired surrogate in string");
      return JSON.stringify(value);
    case "object":
      break;
    default:
      throw new TypeError(`Unsupported canonical JSON type: ${typeof value}`);
  }

  if (ancestors.has(value)) throw new RangeError("Cycle detected in canonical JSON");
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return `[${value.map((item) => canonicalize(item, ancestors)).join(",")}]`;
    }
    const keys = Object.keys(value).sort(compareUtf16);
    const parts = keys.map((k) => `${JSON.stringify(k)}:${canonicalize(value[k], ancestors)}`);
    return `{${parts.join(",")}}`;
  } finally {
    ancestors.delete(value);
  }
}

export function canonicalDigest(domain, value) {
  const canonical = canonicalize(value);
  return createHash("sha256")
    .update(domain, "utf8")
    .update(NUL_BYTE)
    .update(canonical, "utf8")
    .digest("hex");
}

export function signWarrant(claims, secret) {
  if (Buffer.byteLength(secret, "utf8") < 32) {
    throw new RangeError("Warrant secret must be at least 32 UTF-8 bytes");
  }
  if (!DIGEST_RE.test(claims.payloadSha256)) {
    throw new RangeError("Warrant payloadSha256 must be 64 lowercase hex characters");
  }
  const encodedPayload = Buffer.from(canonicalize(claims), "utf8").toString("base64url");
  const sig = createHmac("sha256", secret)
    .update(`${WARRANT_PREFIX}.${encodedPayload}`, "utf8")
    .digest("base64url");
  return `${WARRANT_PREFIX}.${encodedPayload}.${sig}`;
}

export function verifyWarrantToken(token, secret, opts = {}) {
  const parts = String(token).split(".");
  if (parts.length !== 3 || parts[0] !== WARRANT_PREFIX) {
    return { ok: false, reason: "malformed_warrant" };
  }
  const [, encodedPayload, providedSig] = parts;
  const expectedSig = createHmac("sha256", secret)
    .update(`${WARRANT_PREFIX}.${encodedPayload}`, "utf8")
    .digest("base64url");
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, reason: "invalid_signature" };
  }
  let claims;
  try {
    claims = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "invalid_payload_json" };
  }
  for (const key of [
    "warrantId",
    "actionId",
    "orgId",
    "agentId",
    "action",
    "payloadSha256",
    "issuedAt",
    "expiresAt",
  ]) {
    if (typeof claims[key] !== "string" || claims[key].length === 0) {
      return { ok: false, reason: `missing_${key}` };
    }
  }
  const nowMs = (opts.now ?? new Date()).getTime();
  const expMs = Date.parse(claims.expiresAt);
  if (Number.isNaN(expMs) || nowMs >= expMs) {
    return { ok: false, reason: "warrant_expired" };
  }
  if (opts.expectedActionId && claims.actionId !== opts.expectedActionId) {
    return { ok: false, reason: "action_id_mismatch" };
  }
  if (opts.expectedOrgId && claims.orgId !== opts.expectedOrgId) {
    return { ok: false, reason: "org_mismatch" };
  }
  if (opts.expectedPayloadSha256 && claims.payloadSha256 !== opts.expectedPayloadSha256) {
    return { ok: false, reason: "payload_digest_mismatch" };
  }
  return { ok: true, claims };
}

export function buildReceipt(input) {
  if (!Number.isSafeInteger(input.seq) || input.seq < 1) {
    throw new RangeError(`Receipt seq must be a positive integer, got ${input.seq}`);
  }
  if (!DIGEST_RE.test(input.prevHash)) {
    throw new RangeError("Receipt prevHash must be 64 lowercase hex characters");
  }
  const bodyDigest = canonicalDigest(DIGEST_DOMAINS.receiptBody, input.body);
  const envelope = {
    actionId: input.actionId,
    actorId: input.actorId,
    actorType: input.actorType,
    bodyDigest,
    createdAt: input.createdAt,
    id: input.id,
    orgId: input.orgId,
    payloadSha256: input.payloadSha256,
    prevHash: input.prevHash,
    seq: input.seq,
    subjectRef: input.subjectRef,
    verb: input.verb,
  };
  const hash = canonicalDigest(DIGEST_DOMAINS.receiptEnvelope, envelope);
  return { ...input, bodyDigest, hash };
}

export function verifyReceiptRecord(receipt) {
  try {
    const recomputedBody = canonicalDigest(DIGEST_DOMAINS.receiptBody, receipt.body);
    if (recomputedBody !== receipt.bodyDigest) {
      return { ok: false, reason: "body_digest_mismatch" };
    }
    const envelope = {
      actionId: receipt.actionId,
      actorId: receipt.actorId,
      actorType: receipt.actorType,
      bodyDigest: receipt.bodyDigest,
      createdAt: receipt.createdAt,
      id: receipt.id,
      orgId: receipt.orgId,
      payloadSha256: receipt.payloadSha256,
      prevHash: receipt.prevHash,
      seq: receipt.seq,
      subjectRef: receipt.subjectRef,
      verb: receipt.verb,
    };
    const recomputedHash = canonicalDigest(DIGEST_DOMAINS.receiptEnvelope, envelope);
    if (recomputedHash !== receipt.hash) {
      return { ok: false, reason: "envelope_hash_mismatch" };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: `canonicalization_error:${err.message}` };
  }
}

export function verifyReceiptChain(receipts, opts = {}) {
  const startSeq = opts.startSeq ?? 1;
  let expectedPrev = opts.expectedPrevHash ?? GENESIS_PREV_HASH;
  let expectedOrg = opts.expectedOrgId ?? receipts[0]?.orgId ?? null;
  const errors = [];

  if (receipts.length === 0) {
    return {
      ok: true,
      count: 0,
      orgId: expectedOrg,
      headSeq: startSeq - 1,
      headHash: expectedPrev,
      errors,
    };
  }

  for (let i = 0; i < receipts.length; i += 1) {
    const r = receipts[i];
    const expectedSeq = startSeq + i;
    if (expectedOrg === null) expectedOrg = r.orgId;
    if (r.orgId !== expectedOrg) {
      errors.push({ index: i, seq: r.seq, reason: `org_mismatch:${r.orgId}!=${expectedOrg}` });
    }
    if (r.seq !== expectedSeq) {
      errors.push({ index: i, seq: r.seq, reason: `seq_gap:expected_${expectedSeq}` });
    }
    if (r.prevHash !== expectedPrev) {
      errors.push({ index: i, seq: r.seq, reason: "prev_hash_mismatch" });
    }
    const check = verifyReceiptRecord(r);
    if (!check.ok) {
      errors.push({ index: i, seq: r.seq, reason: check.reason });
    }
    expectedPrev = r.hash;
  }

  const last = receipts[receipts.length - 1];
  return {
    ok: errors.length === 0,
    count: receipts.length,
    orgId: expectedOrg,
    headSeq: last.seq,
    headHash: last.hash,
    errors,
  };
}

const CONSENT_RANK = { denied: 0, unknown: 1, analytics: 2, marketing: 3 };

export function effectiveConsentScope(consent) {
  if (!consent) return "unknown";
  let scope = consent.scope ?? "unknown";
  const purposes = [
    consent.analytics_storage,
    consent.ad_storage,
    consent.ad_user_data,
    consent.ad_personalization,
  ].filter((v) => v !== undefined);

  if (purposes.length > 0) {
    let fromPurposes = "unknown";
    if (consent.analytics_storage === "denied") {
      fromPurposes = "denied";
    } else if (
      consent.ad_storage === "granted" &&
      consent.ad_user_data === "granted" &&
      consent.analytics_storage !== "unknown" &&
      (consent.ad_personalization === undefined || consent.ad_personalization === "granted")
    ) {
      fromPurposes = "marketing";
    } else if (consent.analytics_storage === "granted") {
      fromPurposes = "analytics";
    } else if (purposes.every((s) => s === "denied")) {
      fromPurposes = "denied";
    }
    if (CONSENT_RANK[fromPurposes] < CONSENT_RANK[scope]) {
      scope = fromPurposes;
    }
  }

  if (consent.gpc && CONSENT_RANK[scope] > CONSENT_RANK.analytics) {
    scope = "analytics";
  }
  return scope;
}

export function applyConsentGate(event) {
  const scope = effectiveConsentScope(event.consent);
  const allowMarketing = scope === "marketing";
  const allowAnalytics = scope === "marketing" || scope === "analytics";
  const rawClickIds = event.context?.click_ids ?? {};
  const keptClickIds = {};
  const strippedClickIds = [];

  for (const [key, val] of Object.entries(rawClickIds)) {
    if (val === undefined) continue;
    if (allowMarketing) {
      keptClickIds[key] = val;
    } else if (allowAnalytics && ANALYTICS_CLICK_ID_KEYS.has(key)) {
      keptClickIds[key] = val;
    } else if (MARKETING_CLICK_ID_KEYS.has(key) || !allowAnalytics) {
      strippedClickIds.push(key);
    }
  }

  const sanitizedEvent = {
    ...event,
    context: {
      ...event.context,
      click_ids: keptClickIds,
    },
  };

  return { scope, sanitizedEvent, strippedClickIds: strippedClickIds.sort() };
}

export function evaluateConsentRoute(event, destinations) {
  const { scope, sanitizedEvent, strippedClickIds } = applyConsentGate(event);
  const deliveries = destinations.map((dest) => {
    if (dest.category === "marketing" && scope !== "marketing") {
      return {
        destination: dest.id,
        category: dest.category,
        status: "withheld",
        reason: "missing_marketing_consent",
        strippedClickIds,
      };
    }
    if (dest.category === "analytics" && scope !== "analytics" && scope !== "marketing") {
      return {
        destination: dest.id,
        category: dest.category,
        status: "withheld",
        reason: "missing_analytics_consent",
        strippedClickIds,
      };
    }
    return {
      destination: dest.id,
      category: dest.category,
      status: "delivered",
      reason: `${dest.category}_consent_granted`,
      keptClickIds: Object.keys(sanitizedEvent.context.click_ids).sort(),
      strippedClickIds,
    };
  });
  return { effectiveScope: scope, sanitizedEvent, deliveries };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text.length > 0 ? JSON.parse(text) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

function formatCents(cents) {
  return (cents / 100).toFixed(2);
}

async function listenServer(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    server,
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

export async function startReferenceStack() {
  const warrantSecret = randomBytes(32).toString("hex");
  const orgId = "org_demo_growth_os";
  const carts = new Map();
  const orders = new Map();
  const runs = new Map();
  const actions = new Map();
  const warrants = new Map();
  const receipts = [];
  let orderCounter = 1000;
  let runCounter = 0;
  let actionCounter = 0;

  function appendReceipt({ verb, actionId, actorType, actorId, payloadSha256, subjectRef, body }) {
    const prevHash = receipts.length === 0 ? GENESIS_PREV_HASH : receipts[receipts.length - 1].hash;
    const seq = receipts.length + 1;
    const record = buildReceipt({
      id: `rcpt_${String(seq).padStart(4, "0")}`,
      orgId,
      seq,
      verb,
      actionId,
      actorType,
      actorId,
      payloadSha256,
      subjectRef,
      body,
      createdAt: new Date().toISOString(),
      prevHash,
    });
    receipts.push(record);
    return record;
  }

  // 1. Archway Commerce reference server
  const commerce = await listenServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "GET" && (url.pathname === "/ready" || url.pathname === "/health")) {
      return sendJson(res, 200, { ok: true, service: "archway-commerce", apiVersion: "2026-10" });
    }
    if (req.method === "POST" && url.pathname === "/api/2026-10/graphql.json") {
      const body = await readJsonBody(req);
      const query = String(body.query ?? "");
      if (query.includes("cartCreate")) {
        const { unitPriceCents, quantity, giftCardCode, giftCardBalanceCents, currencyCode } = body.variables;
        if (!Number.isSafeInteger(unitPriceCents) || !Number.isSafeInteger(quantity) || !Number.isSafeInteger(giftCardBalanceCents)) {
          return sendJson(res, 400, { errors: [{ message: "Money amounts must be integer minor units" }] });
        }
        const subtotalCents = unitPriceCents * quantity;
        const giftCardAppliedCents = Math.min(subtotalCents, giftCardBalanceCents);
        const amountDueCents = subtotalCents - giftCardAppliedCents;
        const cartId = `gid://archway/Cart/${carts.size + 1}`;
        const cart = {
          id: cartId,
          currencyCode,
          subtotalCents,
          giftCardCode,
          giftCardAppliedCents,
          amountDueCents,
          cost: {
            subtotalAmount: { amount: formatCents(subtotalCents), currencyCode },
            totalAmount: { amount: formatCents(amountDueCents), currencyCode },
          },
          appliedGiftCards: [
            {
              lastCharacters: giftCardCode.slice(-4),
              amountUsed: { amount: formatCents(giftCardAppliedCents), currencyCode },
              balance: { amount: formatCents(giftCardBalanceCents - giftCardAppliedCents), currencyCode },
            },
          ],
        };
        carts.set(cartId, cart);
        return sendJson(res, 200, { data: { cartCreate: { cart, userErrors: [] } } });
      }
      return sendJson(res, 400, { errors: [{ message: "Unsupported Storefront operation" }] });
    }
    if (req.method === "POST" && url.pathname === "/checkout/confirm") {
      const body = await readJsonBody(req);
      const cart = carts.get(body.cartId);
      if (!cart) return sendJson(res, 404, { error: "cart_not_found" });
      if (cart.amountDueCents !== 0) {
        return sendJson(res, 402, { error: "payment_required", amountDueCents: cart.amountDueCents });
      }
      orderCounter += 1;
      const orderId = `gid://archway/Order/${orderCounter}`;
      const orderName = `#${orderCounter}`;
      const order = {
        id: orderId,
        legacyResourceId: String(orderCounter),
        name: orderName,
        displayFinancialStatus: "PAID",
        subtotalCents: cart.subtotalCents,
        giftCardAppliedCents: cart.giftCardAppliedCents,
        amountDueCents: cart.amountDueCents,
        currencyCode: cart.currencyCode,
        totalPriceSet: {
          shopMoney: { amount: formatCents(cart.subtotalCents), currencyCode: cart.currencyCode },
        },
      };
      orders.set(orderId, order);
      return sendJson(res, 200, { confirmed: true, order });
    }
    if (req.method === "POST" && url.pathname === "/admin/api/2026-10/graphql.json") {
      const body = await readJsonBody(req);
      const query = String(body.query ?? "");
      if (query.includes("orders(")) {
        const nodes = Array.from(orders.values()).reverse();
        return sendJson(res, 200, {
          data: { orders: { nodes } },
          extensions: {
            cost: {
              requestedQueryCost: 6,
              actualQueryCost: 4,
              throttleStatus: { maximumAvailable: 2000, currentlyAvailable: 1996, restoreRate: 100 },
            },
          },
        });
      }
      return sendJson(res, 400, { errors: [{ message: "Unsupported Admin operation" }] });
    }
    return sendJson(res, 404, { error: "not_found" });
  });

  // 2. Archway Connections reference server
  const connections = await listenServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/healthz") {
      return sendJson(res, 200, { ok: true, service: "archway-connections", protocolVersion: "archway.event.v1" });
    }
    if (req.method === "POST" && url.pathname === "/v1/events") {
      const event = await readJsonBody(req);
      if (event.protocol_version !== "archway.event.v1") {
        return sendJson(res, 400, { error: "invalid_protocol_version" });
      }
      const destinations = [
        { id: "warehouse_clickhouse", category: "analytics" },
        { id: "meta_capi", category: "marketing" },
      ];
      const trace = evaluateConsentRoute(event, destinations);
      return sendJson(res, 200, {
        accepted: true,
        event_id: event.event_id,
        protocol_version: event.protocol_version,
        effective_consent_scope: trace.effectiveScope,
        deliveries: trace.deliveries,
      });
    }
    return sendJson(res, 404, { error: "not_found" });
  });

  // 4. Archway Action Ledger reference server (started before Flows so Flows can call it)
  const ledger = await listenServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/health") {
      return sendJson(res, 200, { ok: true, service: "archway-action-ledger" });
    }
    if (req.method === "POST" && url.pathname === "/v1/actions") {
      const body = await readJsonBody(req);
      actionCounter += 1;
      const actionId = `act_${String(actionCounter).padStart(4, "0")}`;
      const payloadSha256 = canonicalDigest(DIGEST_DOMAINS.actionPayload, body.input);
      const record = {
        actionId,
        orgId,
        agentId: body.agentId ?? "flows-refund-agent",
        action: body.action,
        target: body.target,
        subjectRef: body.subject,
        amountCents: body.amountCents,
        currency: body.currency,
        input: body.input,
        payloadSha256,
        status: "pending_approval",
      };
      actions.set(actionId, record);
      const receipt = appendReceipt({
        verb: "action.proposed",
        actionId,
        actorType: "agent",
        actorId: record.agentId,
        payloadSha256,
        subjectRef: record.subjectRef,
        body: { action: record.action, target: record.target, amountCents: record.amountCents, currency: record.currency },
      });
      return sendJson(res, 201, { action: record, receipt });
    }
    const decideMatch = /^\/v1\/actions\/([^/]+)\/decide$/.exec(url.pathname);
    if (req.method === "POST" && decideMatch) {
      const actionId = decideMatch[1];
      const record = actions.get(actionId);
      if (!record) return sendJson(res, 404, { error: "action_not_found" });
      const body = await readJsonBody(req);
      if (body.decision !== "approve") {
        record.status = "declined";
        const receipt = appendReceipt({
          verb: "action.declined",
          actionId,
          actorType: "human",
          actorId: body.reviewerId ?? "ops-reviewer",
          payloadSha256: record.payloadSha256,
          subjectRef: record.subjectRef,
          body: { reason: body.reason ?? "declined_by_operator" },
        });
        return sendJson(res, 200, { action: record, receipt });
      }
      record.status = "approved";
      const approvedReceipt = appendReceipt({
        verb: "action.approved",
        actionId,
        actorType: "human",
        actorId: body.reviewerId ?? "ops-reviewer",
        payloadSha256: record.payloadSha256,
        subjectRef: record.subjectRef,
        body: { decision: "approve", note: body.note ?? "Verified order total and refund eligibility" },
      });

      const warrantId = `war_${randomBytes(8).toString("hex")}`;
      const issuedAt = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
      const claims = {
        warrantId,
        actionId,
        orgId: record.orgId,
        agentId: record.agentId,
        action: record.action,
        payloadSha256: record.payloadSha256,
        issuedAt,
        expiresAt,
      };
      const token = signWarrant(claims, warrantSecret);
      warrants.set(warrantId, { claims, consumed: false, consumedAt: null });

      const warrantReceipt = appendReceipt({
        verb: "action.warrant_issued",
        actionId,
        actorType: "system",
        actorId: "archway-action-ledger",
        payloadSha256: record.payloadSha256,
        subjectRef: record.subjectRef,
        body: { warrantId, expiresAt },
      });
      return sendJson(res, 200, {
        action: record,
        warrant: { warrantId, token, claims },
        receipts: [approvedReceipt, warrantReceipt],
      });
    }
    if (req.method === "POST" && url.pathname === "/v1/warrants/consume") {
      const body = await readJsonBody(req);
      const verification = verifyWarrantToken(body.token, warrantSecret, {
        expectedActionId: body.actionId,
        expectedOrgId: orgId,
        expectedPayloadSha256: body.payloadSha256,
      });
      if (!verification.ok) {
        return sendJson(res, 403, { ok: false, code: verification.reason, retryable: false });
      }
      const entry = warrants.get(verification.claims.warrantId);
      if (!entry) {
        return sendJson(res, 404, { ok: false, code: "unknown_warrant", retryable: false });
      }
      if (entry.consumed) {
        return sendJson(res, 409, {
          ok: false,
          code: "warrant_already_consumed",
          warrantId: verification.claims.warrantId,
          consumedAt: entry.consumedAt,
          retryable: false,
        });
      }
      entry.consumed = true;
      entry.consumedAt = new Date().toISOString();
      const record = actions.get(verification.claims.actionId);
      record.status = "succeeded";
      const receipt = appendReceipt({
        verb: "action.succeeded",
        actionId: record.actionId,
        actorType: "agent",
        actorId: record.agentId,
        payloadSha256: record.payloadSha256,
        subjectRef: record.subjectRef,
        body: {
          warrantId: verification.claims.warrantId,
          executionRef: body.executionRef ?? `refund_${record.target}`,
        },
      });
      return sendJson(res, 200, {
        ok: true,
        consumed: true,
        warrantId: verification.claims.warrantId,
        receipt,
      });
    }
    if (req.method === "GET" && url.pathname === "/v1/receipts") {
      return sendJson(res, 200, { orgId, receipts });
    }
    return sendJson(res, 404, { error: "not_found" });
  });

  // 3. Archway Flows reference server
  const flows = await listenServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/readyz") {
      return sendJson(res, 200, { ok: true, service: "archway-flows" });
    }
    if (req.method === "POST" && url.pathname === "/v1/runs") {
      const body = await readJsonBody(req);
      runCounter += 1;
      const runId = `run_${String(runCounter).padStart(4, "0")}`;
      const thresholdCents = body.autoRefundThresholdCents ?? 5000;
      const requiresApproval = body.refundCents > thresholdCents;
      const run = {
        runId,
        workflow: "post_order_refund_guardrail",
        orderId: body.orderId,
        orderName: body.orderName,
        refundCents: body.refundCents,
        thresholdCents,
        requiresApproval,
        guardrailReason: requiresApproval ? "amount_exceeds_auto_refund_threshold" : "within_auto_refund_threshold",
        status: requiresApproval ? "awaiting_human_approval" : "completed",
        steps: [
          { name: "ingest_order_event", status: "completed" },
          {
            name: "evaluate_guardrail",
            status: "completed",
            requiresApproval,
          },
          {
            name: "await_action_ledger_warrant",
            status: requiresApproval ? "waiting" : "skipped",
          },
        ],
      };
      runs.set(runId, run);
      return sendJson(res, 201, run);
    }
    const resumeMatch = /^\/v1\/runs\/([^/]+)\/resume$/.exec(url.pathname);
    if (req.method === "POST" && resumeMatch) {
      const runId = resumeMatch[1];
      const run = runs.get(runId);
      if (!run) return sendJson(res, 404, { error: "run_not_found" });
      const body = await readJsonBody(req);
      if (!body.warrantToken || !body.actionId || !body.payloadSha256) {
        return sendJson(res, 400, { error: "missing_warrant_binding" });
      }
      const consumeRes = await fetch(`${ledger.url}/v1/warrants/consume`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token: body.warrantToken,
          actionId: body.actionId,
          payloadSha256: body.payloadSha256,
          executionRef: `refund_${run.orderName}`,
        }),
      });
      const consumeData = await consumeRes.json();
      if (!consumeRes.ok) {
        return sendJson(res, consumeRes.status, { error: "warrant_rejected", detail: consumeData });
      }
      run.status = "completed";
      run.steps[2].status = "completed";
      run.steps.push({ name: "execute_governed_refund", status: "completed", warrantId: consumeData.warrantId });
      return sendJson(res, 200, { run, consumption: consumeData });
    }
    return sendJson(res, 404, { error: "not_found" });
  });

  return {
    urls: {
      commerce: commerce.url,
      connections: connections.url,
      flows: flows.url,
      ledger: ledger.url,
    },
    async close() {
      await Promise.all([commerce.close(), connections.close(), flows.close(), ledger.close()]);
    },
  };
}

async function probeEndpoint(url, timeoutMs) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return { ok: res.ok, status: res.status, url };
  } catch (err) {
    return { ok: false, status: null, url, error: err.message };
  }
}

export async function probeLiveHealth(urls, timeoutMs = 3000) {
  const commerceReady = await probeEndpoint(`${urls.commerce}/ready`, timeoutMs);
  const commerceProbe =
    commerceReady.ok || commerceReady.status !== 404
      ? commerceReady
      : await probeEndpoint(`${urls.commerce}/health`, timeoutMs);

  const [connectionsProbe, flowsProbe, ledgerProbe] = await Promise.all([
    probeEndpoint(`${urls.connections}/healthz`, timeoutMs),
    probeEndpoint(`${urls.flows}/readyz`, timeoutMs),
    probeEndpoint(`${urls.ledger}/health`, timeoutMs),
  ]);

  const checks = [
    { service: "commerce", ...commerceProbe },
    { service: "connections", ...connectionsProbe },
    { service: "flows", ...flowsProbe },
    { service: "ledger", ...ledgerProbe },
  ];

  return {
    ok: checks.every((c) => c.ok),
    checks,
  };
}

async function postJson(url, payload, headers = {}) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

export async function runOrderFlowDemo(options = {}) {
  const mode = options.mode ?? "self-contained";
  const startedAt = Date.now();
  let stack = null;
  let urls = options.urls;

  if (mode === "self-contained") {
    stack = await startReferenceStack();
    urls = stack.urls;
  } else if (mode === "live") {
    urls = {
      commerce: (options.urls?.commerce ?? process.env.COMMERCE_URL ?? "http://127.0.0.1:4318").replace(/\/+$/, ""),
      connections: (options.urls?.connections ?? process.env.CONNECTIONS_URL ?? "http://127.0.0.1:8787").replace(/\/+$/, ""),
      flows: (options.urls?.flows ?? process.env.FLOWS_URL ?? "http://127.0.0.1:4101").replace(/\/+$/, ""),
      ledger: (options.urls?.ledger ?? process.env.LEDGER_URL ?? "http://127.0.0.1:4100").replace(/\/+$/, ""),
    };
    const health = await probeLiveHealth(urls, options.healthTimeoutMs ?? 3000);
    if (!health.ok) {
      const failed = health.checks
        .filter((c) => !c.ok)
        .map((c) => `${c.service} (${c.url}: ${c.status ?? c.error})`)
        .join(", ");
      const err = new Error(`Live health probe failed closed: ${failed}`);
      err.code = "LIVE_HEALTH_FAILED";
      err.health = health;
      throw err;
    }
  } else {
    throw new RangeError(`Unsupported mode: ${mode}`);
  }

  try {
    // Stage 1: Archway Commerce (deterministic integer minor units, $79.00 order + $79.00 gift card = $0.00 due)
    const cartRes = await postJson(
      `${urls.commerce}/api/2026-10/graphql.json`,
      {
        query: "mutation cartCreate { cartCreate { cart { id cost { subtotalAmount { amount currencyCode } totalAmount { amount currencyCode } } } } }",
        variables: {
          unitPriceCents: 7900,
          quantity: 1,
          giftCardCode: "DEMO-GIFT-CARD-2026",
          giftCardBalanceCents: 7900,
          currencyCode: "USD",
        },
      },
      { "x-shopify-storefront-access-token": process.env.COMMERCE_STOREFRONT_TOKEN ?? "demo-storefront-token" },
    );
    if (!cartRes.ok || !cartRes.data?.data?.cartCreate?.cart) {
      throw new Error(`Stage 1 cartCreate failed (HTTP ${cartRes.status})`);
    }
    const cart = cartRes.data.data.cartCreate.cart;

    const confirmRes = await postJson(`${urls.commerce}/checkout/confirm`, { cartId: cart.id });
    if (!confirmRes.ok || !confirmRes.data?.confirmed) {
      throw new Error(`Stage 1 checkout confirm failed (HTTP ${confirmRes.status})`);
    }
    const confirmedOrder = confirmRes.data.order;

    const adminRes = await postJson(
      `${urls.commerce}/admin/api/2026-10/graphql.json`,
      {
        query: "query RecentOrders { orders(first: 5, reverse: true) { nodes { id name displayFinancialStatus totalPriceSet { shopMoney { amount currencyCode } } } } }",
      },
      { "x-shopify-access-token": process.env.COMMERCE_ADMIN_TOKEN ?? "demo-admin-token" },
    );
    if (!adminRes.ok || !adminRes.data?.data?.orders?.nodes?.length) {
      throw new Error(`Stage 1 Admin GraphQL readback failed (HTTP ${adminRes.status})`);
    }
    const adminOrder = adminRes.data.data.orders.nodes.find((o) => o.id === confirmedOrder.id);
    if (!adminOrder) {
      throw new Error(`Stage 1 Admin GraphQL did not return created order ${confirmedOrder.id}`);
    }

    // Stage 2: Archway Connections (archway.event.v1 consent-aware routing)
    const orderEvent = {
      protocol_version: "archway.event.v1",
      event_id: `purchase_${confirmedOrder.legacyResourceId}`,
      type: "track",
      event_name: "order_completed",
      occurred_at: new Date().toISOString(),
      source: "server",
      environment: "production",
      identity: {
        instance_id: "inst_demo_001",
        session_id: "sess_demo_001",
        user_id: "cust_demo_42",
      },
      context: {
        page_path: "/checkout/thank-you",
        click_ids: {
          ga: "GA1.1.402918.1767225600",
          fbclid: "IwAR-demo-marketing-id",
          gclid: "Cj0KCQ-demo-ads-id",
        },
      },
      consent: {
        scope: "analytics",
        analytics_storage: "granted",
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
        gpc: true,
      },
      properties: {
        order_id: confirmedOrder.id,
        order_name: confirmedOrder.name,
        total_cents: confirmedOrder.subtotalCents,
        amount_due_cents: confirmedOrder.amountDueCents,
        currency: confirmedOrder.currencyCode,
      },
    };
    const connRes = await postJson(
      `${urls.connections}/v1/events`,
      orderEvent,
      process.env.CONNECTIONS_API_KEY ? { authorization: `Bearer ${process.env.CONNECTIONS_API_KEY}` } : {},
    );
    if (!connRes.ok || !connRes.data?.accepted) {
      throw new Error(`Stage 2 Connections ingest failed (HTTP ${connRes.status})`);
    }

    // Stage 3: Archway Flows (durable workflow pauses on high-value refund guardrail)
    const refundCents = confirmedOrder.subtotalCents;
    const flowStartRes = await postJson(
      `${urls.flows}/v1/runs`,
      {
        orderId: confirmedOrder.id,
        orderName: confirmedOrder.name,
        refundCents,
        autoRefundThresholdCents: 5000,
      },
      process.env.FLOWS_TOKEN ? { authorization: `Bearer ${process.env.FLOWS_TOKEN}` } : {},
    );
    if (!flowStartRes.ok || flowStartRes.data?.status !== "awaiting_human_approval") {
      throw new Error(`Stage 3 Flows guardrail pause failed (HTTP ${flowStartRes.status})`);
    }

    // Stage 4: Archway Action Ledger (propose -> approve -> single-use war_v1 warrant -> replay rejection -> offline receipt verification)
    const ledgerHeaders = process.env.ACTION_LEDGER_API_KEY
      ? { authorization: `Bearer ${process.env.ACTION_LEDGER_API_KEY}` }
      : {};
    const proposeInput = {
      orderId: confirmedOrder.id,
      orderName: confirmedOrder.name,
      refundCents,
      currency: confirmedOrder.currencyCode,
      flowRunId: flowStartRes.data.runId,
    };
    const proposeRes = await postJson(
      `${urls.ledger}/v1/actions`,
      {
        agentId: "flows-refund-agent",
        action: "refund.create",
        target: `order:${confirmedOrder.name}`,
        subject: `order:${confirmedOrder.legacyResourceId}`,
        amountCents: refundCents,
        currency: confirmedOrder.currencyCode,
        input: proposeInput,
      },
      ledgerHeaders,
    );
    if (!proposeRes.ok || !proposeRes.data?.action?.actionId) {
      throw new Error(`Stage 4 Action Ledger propose failed (HTTP ${proposeRes.status})`);
    }
    const action = proposeRes.data.action;

    const decideRes = await postJson(
      `${urls.ledger}/v1/actions/${action.actionId}/decide`,
      {
        decision: "approve",
        reviewerId: "operator_demo",
        note: "Order total and return policy verified",
      },
      ledgerHeaders,
    );
    if (!decideRes.ok || !decideRes.data?.warrant?.token) {
      throw new Error(`Stage 4 Action Ledger approval failed (HTTP ${decideRes.status})`);
    }
    const warrant = decideRes.data.warrant;

    // Resume Flows with the signed single-use warrant (executes side effect once)
    const flowResumeRes = await postJson(
      `${urls.flows}/v1/runs/${flowStartRes.data.runId}/resume`,
      {
        actionId: action.actionId,
        payloadSha256: action.payloadSha256,
        warrantToken: warrant.token,
      },
      process.env.FLOWS_TOKEN ? { authorization: `Bearer ${process.env.FLOWS_TOKEN}` } : {},
    );
    if (!flowResumeRes.ok || flowResumeRes.data?.run?.status !== "completed") {
      throw new Error(`Stage 3/4 Flows resume with warrant failed (HTTP ${flowResumeRes.status})`);
    }

    // Attempt to replay the exact same single-use war_v1 warrant (must be rejected with HTTP 409)
    const replayRes = await postJson(
      `${urls.ledger}/v1/warrants/consume`,
      {
        token: warrant.token,
        actionId: action.actionId,
        payloadSha256: action.payloadSha256,
        executionRef: `replay_${confirmedOrder.name}`,
      },
      ledgerHeaders,
    );

    // Fetch receipt log and verify the SHA-256 hash chain offline
    const receiptsRes = await fetch(`${urls.ledger}/v1/receipts`, { headers: ledgerHeaders });
    const receiptsPayload = await receiptsRes.json();
    const receiptChain = verifyReceiptChain(receiptsPayload.receipts, { expectedOrgId: receiptsPayload.orgId });

    return {
      mode,
      elapsedMs: Date.now() - startedAt,
      urls,
      commerce: {
        cart,
        confirmedOrder,
        adminOrder,
      },
      connections: connRes.data,
      flows: {
        pausedRun: flowStartRes.data,
        completedRun: flowResumeRes.data.run,
      },
      ledger: {
        action,
        warrant,
        replayAttempt: {
          httpStatus: replayRes.status,
          rejected: replayRes.status === 409 && replayRes.data?.code === "warrant_already_consumed",
          code: replayRes.data?.code ?? null,
        },
        receipts: receiptsPayload.receipts,
        receiptChain,
      },
    };
  } finally {
    if (stack) {
      await stack.close();
    }
  }
}

function printHumanSummary(result) {
  const modeNote =
    result.mode === "self-contained"
      ? "self-contained (local loopback reference servers implementing Archway wire contracts; zero Docker or credentials)"
      : "live (running Docker Compose stacks via COMMERCE_URL, CONNECTIONS_URL, FLOWS_URL, LEDGER_URL)";

  console.log("Archway Growth OS walkthrough: One Order Through Four Engines");
  console.log(`Mode: ${modeNote}`);
  console.log("");

  console.log("1. Archway Commerce (deterministic integer minor units and Admin GraphQL readback)");
  console.log(`   Subtotal:     ${result.commerce.confirmedOrder.subtotalCents} cents ($${formatCents(result.commerce.confirmedOrder.subtotalCents)} USD)`);
  console.log(`   Gift card:   -${result.commerce.confirmedOrder.giftCardAppliedCents} cents ($${formatCents(result.commerce.confirmedOrder.giftCardAppliedCents)} USD)`);
  console.log(`   Amount due:   ${result.commerce.confirmedOrder.amountDueCents} cents ($${formatCents(result.commerce.confirmedOrder.amountDueCents)} USD)`);
  console.log(`   Order ID:     ${result.commerce.adminOrder.id} (${result.commerce.adminOrder.name}, ${result.commerce.adminOrder.displayFinancialStatus})`);
  console.log("");

  console.log("2. Archway Connections (archway.event.v1 consent-aware destination routing)");
  console.log(`   Event ID:     ${result.connections.event_id} (effective scope: ${result.connections.effective_consent_scope})`);
  for (const d of result.connections.deliveries) {
    const extra = d.strippedClickIds?.length ? ` [stripped: ${d.strippedClickIds.join(", ")}]` : "";
    console.log(`   Destination:  ${d.destination} (${d.category}) -> ${d.status} (${d.reason})${extra}`);
  }
  console.log("");

  console.log("3. Archway Flows (durable workflow guardrail and human approval)");
  console.log(`   Run ID:        ${result.flows.pausedRun.runId} (${result.flows.pausedRun.workflow})`);
  console.log(`   Guardrail:     refund ${result.flows.pausedRun.refundCents} cents > threshold ${result.flows.pausedRun.thresholdCents} cents -> ${result.flows.pausedRun.status}`);
  console.log(`   After warrant: ${result.flows.completedRun.status}`);
  console.log("");

  console.log("4. Archway Action Ledger (RFC 8785 war_v1 single-use warrant and offline receipt chain)");
  console.log(`   Action ID:     ${result.ledger.action.actionId} (payloadSha256: ${result.ledger.action.payloadSha256.slice(0, 16)}...)`);
  console.log(`   Warrant:       ${result.ledger.warrant.warrantId} (${result.ledger.warrant.token.slice(0, 24)}...)`);
  console.log(`   Replay check:  HTTP ${result.ledger.replayAttempt.httpStatus} (${result.ledger.replayAttempt.code})`);
  console.log(`   Receipt chain: ${result.ledger.receiptChain.count} receipts, receipt_chain_valid=${result.ledger.receiptChain.ok}, head=${result.ledger.receiptChain.headHash.slice(0, 16)}...`);
  console.log("");
  console.log(`Completed all 4 stages in ${result.elapsedMs} ms.`);
}

function parseCliArgs(argv) {
  let mode = "self-contained";
  let explicitMode = null;
  let json = false;
  let help = false;

  for (const arg of argv) {
    if (arg === "--self-contained") {
      if (explicitMode && explicitMode !== "self-contained") {
        throw new Error("Cannot combine --self-contained and --live");
      }
      explicitMode = "self-contained";
      mode = "self-contained";
    } else if (arg === "--live") {
      if (explicitMode && explicitMode !== "live") {
        throw new Error("Cannot combine --self-contained and --live");
      }
      explicitMode = "live";
      mode = "live";
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--help" || arg === "-h") {
      help = true;
    } else {
      throw new Error(`Unknown flag: ${arg}`);
    }
  }
  return { mode, json, help };
}

async function main() {
  const { mode, json, help } = parseCliArgs(process.argv.slice(2));
  if (help) {
    console.log("Usage: node demos/growth-os-order-flow/demo.mjs [--self-contained | --live] [--json]");
    console.log("");
    console.log("Options:");
    console.log("  --self-contained  Default. Runs against local loopback reference servers on ephemeral ports.");
    console.log("  --live            Targets running stacks via COMMERCE_URL, CONNECTIONS_URL, FLOWS_URL, LEDGER_URL.");
    console.log("  --json            Prints the full structured JSON trace.");
    return;
  }

  const result = await runOrderFlowDemo({ mode });
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    printHumanSummary(result);
  }
  if (!result.ledger.receiptChain.ok || !result.ledger.replayAttempt.rejected) {
    process.exit(1);
  }
}

const isDirectMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectMain) {
  main().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}
