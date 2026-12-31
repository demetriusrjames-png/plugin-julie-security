import test from "node:test";
import assert from "node:assert/strict";

// Node >=22.6 strips types from .ts, so tests run with zero installs.
// All network access is mocked: no live Julie API call, no free check burned.
import plugin, {
  auditContract,
  quarantineStatus,
  resolveConfig,
  extractContract,
  extractChain,
} from "../src/index.ts";

const CONTRACT = "0x0000000000000000000000000000000000000001";

function mockFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  };
  fn.calls = calls;
  return fn;
}
const json = (status, body) => ({ status, json: async () => body });
const cfg = (fetchFn, extra = {}) => resolveConfig(null, { fetchFn, ...extra });
const msg = (text) => ({ content: { text } });

test("plugin shape: name, 3 actions, 1 provider", () => {
  assert.equal(plugin.name, "plugin-julie-security");
  assert.deepEqual(
    plugin.actions.map((a) => a.name),
    ["AUDIT_CONTRACT", "CHECK_HONEYPOT", "QUARANTINE_STATUS"],
  );
  assert.equal(plugin.providers.length, 1);
  for (const a of plugin.actions) {
    assert.ok(a.description.length > 40, a.name);
    assert.ok(a.examples.length >= 1, a.name);
    assert.equal(typeof a.validate, "function");
    assert.equal(typeof a.handler, "function");
  }
});

test("extractContract / extractChain", () => {
  assert.equal(extractContract(`check ${CONTRACT} on base`), CONTRACT);
  assert.equal(extractContract("no address here"), undefined);
  assert.equal(extractChain("on arbitrum please"), "arbitrum");
  assert.equal(extractChain("solana mint"), "solana");
  assert.equal(extractChain("no chain mentioned"), "base");
});

test("PROCEED is the only safe verdict", async () => {
  const fetchFn = mockFetch(async () =>
    json(200, { verdict: "PROCEED", score: 12, quarantined: false, chain: "base", evidence: [] }),
  );
  const r = await auditContract(cfg(fetchFn), CONTRACT, "base");
  assert.equal(r.ok, true);
  assert.equal(r.safeToSwap, true);
  assert.match(fetchFn.calls[0].url, /\/api\/audit\?contract=0x0+1&chain=base$/);
});

test("BLOCK and WARN both fail closed (safeToSwap false)", async () => {
  for (const [verdict, score, quarantined] of [["BLOCK", 91, true], ["WARN", 35, true]]) {
    const fetchFn = mockFetch(async () => json(200, { verdict, score, quarantined, evidence: ["uncertified"] }));
    const r = await auditContract(cfg(fetchFn), CONTRACT, "base");
    assert.equal(r.ok, true);
    assert.equal(r.safeToSwap, false, verdict);
    assert.equal(r.verdict, verdict);
  }
});

test("unknown/garbage verdict fails closed", async () => {
  const fetchFn = mockFetch(async () => json(200, { verdict: "MAYBE", score: 1 }));
  const r = await auditContract(cfg(fetchFn), CONTRACT, "base");
  assert.equal(r.safeToSwap, false);
  assert.equal(r.verdict, "UNKNOWN");
});

test("402: payment required, no autopay, clear $0.01 message", async () => {
  const fetchFn = mockFetch(async () => json(402, { accepts: [{ amount: "10000" }] }));
  const r = await auditContract(cfg(fetchFn), CONTRACT, "base");
  assert.equal(r.ok, false);
  assert.equal(r.paymentRequired, true);
  assert.equal(r.safeToSwap, false);
  assert.match(r.error, /\$0\.01/);
  assert.match(r.error, /10 free/);
  assert.match(r.error, /do not trade/i);
  assert.equal(fetchFn.calls.length, 1, "exactly one request: no payment retry");
});

test("network error fails closed", async () => {
  const fetchFn = mockFetch(async () => { throw new Error("boom"); });
  const r = await auditContract(cfg(fetchFn), CONTRACT, "base");
  assert.equal(r.ok, false);
  assert.equal(r.safeToSwap, false);
  assert.match(r.error, /do not trade/i);
});

test("session key header sent only when configured", async () => {
  const fetchFn = mockFetch(async () => json(200, { verdict: "PROCEED", score: 1, quarantined: false }));
  await auditContract(cfg(fetchFn, { sessionKey: "test-session" }), CONTRACT, "base");
  assert.equal(fetchFn.calls[0].init.headers["x-session-key"], "test-session");
  const fetchFn2 = mockFetch(async () => json(200, { verdict: "PROCEED", score: 1, quarantined: false }));
  await auditContract(cfg(fetchFn2), CONTRACT, "base");
  assert.equal(fetchFn2.calls[0].init.headers["x-session-key"], undefined);
});

test("quarantine status parses total", async () => {
  const fetchFn = mockFetch(async () => json(200, { total: 937380 }));
  const r = await quarantineStatus(cfg(fetchFn));
  assert.equal(r.ok, true);
  assert.equal(r.total, 937380);
  assert.match(fetchFn.calls[0].url, /\/api\/quarantine\/count$/);
});

test("action handler: BLOCK completes but safeToSwap=false, callback fired", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => json(200, { verdict: "BLOCK", score: 88, quarantined: true, evidence: ["honeypot pattern"] });
  try {
    const action = plugin.actions.find((a) => a.name === "CHECK_HONEYPOT");
    assert.equal(await action.validate(null, msg(`honeypot check ${CONTRACT} on bsc`)), true);
    let callbackText = "";
    const result = await action.handler(null, msg(`honeypot check ${CONTRACT} on bsc`), undefined, undefined, async (c) => { callbackText = c.text; });
    assert.equal(result.success, true);
    assert.equal(result.data.safeToSwap, false);
    assert.equal(result.data.chain, "bsc");
    assert.match(callbackText, /BLOCK/);
    assert.match(callbackText, /do not trade/i);
  } finally {
    globalThis.fetch = original;
  }
});

test("action handler: missing contract fails closed without a network call", async () => {
  const original = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; return json(200, {}); };
  try {
    const action = plugin.actions.find((a) => a.name === "AUDIT_CONTRACT");
    const result = await action.handler(null, msg("audit that token"), undefined, {}, async () => {});
    assert.equal(result.success, false);
    assert.equal(result.data.safeToSwap, false);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = original;
  }
});

test("provider is static (no network) and states the gate rule + pricing", async () => {
  const result = await plugin.providers[0].get(null, msg("hi"));
  assert.match(result.text, /only verdict PROCEED/);
  assert.match(result.text, /10 free/);
  assert.match(result.text, /\$0\.01/);
  assert.match(result.text, /never holds a private key/);
});
