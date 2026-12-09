// Provider health checks with a simulated network: what each answer means, that no secret ever appears in the
// result, and the ten-minute cache. Run: NODE_PATH=scripts/migz/stubs tsx --tsconfig ./tsconfig.json scripts/providers/health.test.mts
import assert from "node:assert/strict";

const SECRETS = { HEYGEN_API_KEY: "hg-secret-123", HF_API_KEY_ID: "hf-id-456", HF_API_KEY_SECRET: "hf-secret-789", META_SYSTEM_USER_TOKEN: "EAAG-meta-token-000" };
Object.assign(process.env, SECRETS, { RENDER_WORKER_URL: "https://worker.test/" });

const { providerHealth, resetProviderHealthCache, checkHeygen, checkHiggsfield, checkMeta, checkRenderWorker } = await import("../../src/lib/providers/health.ts");

type Answer = { status: number; body?: unknown } | "throw" | "timeout";
const json = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let answers: Record<string, Answer> = {};
const seen: { url: string; headers: Record<string, string>; method: string }[] = [];
const fake = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  seen.push({ url, headers: (init?.headers ?? {}) as Record<string, string>, method: init?.method ?? "GET" });
  const key = Object.keys(answers).find((k) => url.includes(k));
  if (!key) throw new Error(`unexpected call ${url}`);
  const a = answers[key];
  if (a === "throw") throw new TypeError(`fetch failed for ${url}`);
  if (a === "timeout") throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
  return json(a.status, a.body);
}) as typeof fetch;

const healthy: Record<string, Answer> = {
  "api.heygen.com/v3/users/me": { status: 200, body: { data: { email: "someone@example.com", wallet: { currency: "usd", remaining_balance: 42.5, auto_reload: { enabled: true } } } } },
  "api.higgsfield.ai/requests/": { status: 404, body: { detail: "not found" } },
  "/me/adaccounts": { status: 200, body: { data: [{ account_status: 1 }] } },
  "/me?fields=id": { status: 200, body: { id: "1" } },
  "worker.test/health": { status: 200, body: { ok: true } },
};

// All healthy
answers = { ...healthy };
const all = await providerHealth({ fetch: fake, fresh: true });
assert.deepEqual(Object.fromEntries(Object.entries(all.providers).map(([k, v]) => [k, v.state])), { meta: "ok", higgsfield: "ok", heygen: "ok", renderWorker: "ok" });
assert.equal(all.providers.heygen.detail, "Key OK, $42.50 in the wallet, auto-reload on");
assert.equal(all.providers.meta.detail, "Token OK, 1 ad account");
assert.equal(all.providers.higgsfield.detail, "Key OK");
assert.ok(Object.values(all.providers).every((p) => p.ok));
// Only GETs; the Meta token goes in a header, never the URL; the worker URL's trailing slash is handled
assert.ok(seen.every((c) => c.method === "GET"), "free reads only");
assert.ok(seen.every((c) => !Object.values(SECRETS).some((s) => c.url.includes(s))), "no secret in any URL");
assert.ok(seen.some((c) => c.url === "https://worker.test/health"));
assert.equal(seen.find((c) => c.url.includes("/me?fields=id"))!.headers.Authorization, `Bearer ${SECRETS.META_SYSTEM_USER_TOKEN}`);
assert.equal(seen.find((c) => c.url.includes("higgsfield"))!.headers.Authorization, `Key ${SECRETS.HF_API_KEY_ID}:${SECRETS.HF_API_KEY_SECRET}`);

// HeyGen low balance (today's real state: $0.22, auto-reload off) warns but still counts as working
answers["api.heygen.com/v3/users/me"] = { status: 200, body: { data: { wallet: { remaining_balance: 0.22, auto_reload: { enabled: false } } } } };
const low = await checkHeygen(fake);
assert.deepEqual([low.state, low.ok], ["warn", true]);
assert.equal(low.detail, "Key OK, but only $0.22 left in the wallet (under $5), auto-reload off");
assert.ok(!JSON.stringify(low).includes("example.com"), "the account email never comes back");

// Bad keys
answers = { ...healthy, "api.heygen.com/v3/users/me": { status: 401 }, "api.higgsfield.ai/requests/": { status: 401 }, "/me?fields=id": { status: 400, body: { error: { message: `Invalid OAuth access token ${SECRETS.META_SYSTEM_USER_TOKEN}`, type: "OAuthException", code: 190 } } } };
const bad = await providerHealth({ fetch: fake, fresh: true });
assert.deepEqual([bad.providers.heygen.state, bad.providers.higgsfield.state, bad.providers.meta.state], ["down", "down", "down"]);
assert.equal(bad.providers.higgsfield.detail, "The API key was refused (401)");
assert.equal(bad.providers.meta.detail, "The system user token was refused (400 code 190 OAuthException)");
assert.ok(!bad.providers.meta.ok);

// Meta: no ad accounts, or none active
answers = { ...healthy, "/me/adaccounts": { status: 200, body: { data: [] } } };
assert.deepEqual([(await checkMeta(fake)).state, (await checkMeta(fake)).detail], ["warn", "Token OK, but it can't see any ad account"]);
answers = { ...healthy, "/me/adaccounts": { status: 200, body: { data: [{ account_status: 1 }, { account_status: 2 }] } } };
assert.equal((await checkMeta(fake)).detail, "Token OK, 2 ad accounts, 1 active");
answers = { ...healthy, "/me/adaccounts": { status: 200, body: { data: [{ account_status: 3 }] } } };
assert.deepEqual([(await checkMeta(fake)).state, (await checkMeta(fake)).detail], ["warn", "Token OK, 1 ad account, 0 active: none can run ads"]);

// Network failures: a short reason, nothing from the request (the thrown message quotes the URL)
answers = { ...healthy, "worker.test/health": "throw", "api.higgsfield.ai/requests/": "timeout", "/me?fields=id": "throw" };
const net = await providerHealth({ fetch: fake, fresh: true });
assert.equal(net.providers.renderWorker.detail, "Render worker: couldn't reach it");
assert.equal(net.providers.higgsfield.detail, "Higgsfield: no answer within 8s");
assert.equal(net.providers.meta.state, "down");
answers = { ...healthy, "worker.test/health": { status: 503 } };
assert.equal((await checkRenderWorker(fake)).detail, "Health check answered 503");

// Not set up: "off", and no call is made for it
delete process.env.RENDER_WORKER_URL;
delete process.env.HEYGEN_API_KEY;
answers = { ...healthy };
seen.length = 0;
const off = await providerHealth({ fetch: fake, fresh: true });
assert.deepEqual([off.providers.renderWorker.state, off.providers.heygen.state], ["off", "off"]);
assert.ok(off.providers.renderWorker.ok === false && off.providers.renderWorker.detail.includes("RENDER_WORKER_URL"));
assert.ok(!seen.some((c) => c.url.includes("worker.test") || c.url.includes("heygen")));
delete process.env.HF_API_KEY_SECRET;
assert.equal((await checkHiggsfield(fake)).state, "off");
process.env.HF_API_KEY_SECRET = SECRETS.HF_API_KEY_SECRET;

// No secret anywhere in any result
for (const r of [all, low, bad, net, off]) for (const s of Object.values(SECRETS)) assert.ok(!JSON.stringify(r).includes(s), `secret leaked: ${s.slice(0, 4)}…`);

// The cache: a second call within ten minutes makes no request; `fresh` checks again
resetProviderHealthCache();
seen.length = 0;
const first = await providerHealth({ fetch: fake });
const calls = seen.length;
assert.ok(calls > 0);
const again = await providerHealth({ fetch: fake });
assert.equal(seen.length, calls, "served from the cache");
assert.equal(again.checkedAt, first.checkedAt);
await providerHealth({ fetch: fake, fresh: true });
assert.equal(seen.length, calls * 2, "fresh checks again");
// Concurrent callers share one check
resetProviderHealthCache();
seen.length = 0;
await Promise.all([providerHealth({ fetch: fake }), providerHealth({ fetch: fake }), providerHealth({ fetch: fake })]);
assert.equal(seen.length, calls);

console.log("provider health: all checks passed");
