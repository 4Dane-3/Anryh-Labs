import "server-only";

// Provider health for the staff console: is each outside service Migz depends on reachable, and is our key
// still good? Free endpoints only (nothing here generates, spends or changes anything), cached for about ten
// minutes so a busy admin page never hammers them. Details are written for staff and never carry a key,
// token or account email: errors are reduced to a status code or a short, fixed reason.

export type ProviderKey = "meta" | "higgsfield" | "heygen" | "renderWorker";
/** ok: working. warn: working, but needs attention soon. down: failing. off: not set up here. */
export type ProviderState = "ok" | "warn" | "down" | "off";
export type ProviderStatus = { label: string; ok: boolean; state: ProviderState; detail: string };
export type ProviderHealth = { checkedAt: string; providers: Record<ProviderKey, ProviderStatus> };

export const HEALTH_TTL_MS = 10 * 60_000;
/** Under this much in the HeyGen wallet, founder lip-sync videos are about to stop. */
export const HEYGEN_LOW_BALANCE_USD = 5;
const TIMEOUT_MS = 8_000;
const META_VERSION = () => process.env.META_GRAPH_VERSION || "v25.0";
// A request id that can't exist: Higgsfield answers 404 for it when the key is good, 401 when it isn't
const FAKE_HF_REQUEST = "00000000-0000-0000-0000-000000000000";

const LABELS: Record<ProviderKey, string> = { meta: "Meta", higgsfield: "Higgsfield", heygen: "HeyGen", renderWorker: "Render worker" };

const status = (key: ProviderKey, state: ProviderState, detail: string): ProviderStatus => ({ label: LABELS[key], ok: state === "ok" || state === "warn", state, detail });

type Fetch = typeof fetch;

async function get(f: Fetch, url: string, headers: Record<string, string>) {
  return f(url, { headers, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
}

/** A thrown fetch, as a short reason with nothing from the request in it (URLs and headers can carry keys). */
function failure(e: unknown) {
  const name = e instanceof Error ? e.name : "";
  return name === "TimeoutError" || name === "AbortError" ? `no answer within ${TIMEOUT_MS / 1000}s` : "couldn't reach it";
}

const json = async (res: Response) => (await res.json().catch(() => null)) as Record<string, unknown> | null;

export async function checkHeygen(f: Fetch = fetch): Promise<ProviderStatus> {
  const key = process.env.HEYGEN_API_KEY?.trim();
  if (!key) return status("heygen", "off", "HEYGEN_API_KEY isn't set");
  try {
    const res = await get(f, "https://api.heygen.com/v3/users/me", { "x-api-key": key });
    if (res.status === 401 || res.status === 403) return status("heygen", "down", `The API key was refused (${res.status})`);
    if (!res.ok) return status("heygen", "down", `HeyGen answered ${res.status}`);
    const wallet = ((await json(res))?.data as { wallet?: { remaining_balance?: unknown; auto_reload?: { enabled?: unknown } } } | undefined)?.wallet;
    const balance = Number(wallet?.remaining_balance);
    if (!Number.isFinite(balance)) return status("heygen", "ok", "Key OK (no wallet balance in the answer)");
    const reload = wallet?.auto_reload?.enabled === true ? "auto-reload on" : "auto-reload off";
    const money = `$${balance.toFixed(2)}`;
    return balance < HEYGEN_LOW_BALANCE_USD
      ? status("heygen", "warn", `Key OK, but only ${money} left in the wallet (under $${HEYGEN_LOW_BALANCE_USD}), ${reload}`)
      : status("heygen", "ok", `Key OK, ${money} in the wallet, ${reload}`);
  } catch (e) {
    return status("heygen", "down", `HeyGen: ${failure(e)}`);
  }
}

export async function checkHiggsfield(f: Fetch = fetch): Promise<ProviderStatus> {
  const id = process.env.HF_API_KEY_ID?.trim();
  const secret = process.env.HF_API_KEY_SECRET?.trim();
  if (!id || !secret) return status("higgsfield", "off", "HF_API_KEY_ID and HF_API_KEY_SECRET aren't both set");
  try {
    const res = await get(f, `https://api.higgsfield.ai/requests/${FAKE_HF_REQUEST}/status`, { Authorization: `Key ${id}:${secret}` });
    if (res.status === 404) return status("higgsfield", "ok", "Key OK");
    if (res.status === 401 || res.status === 403) return status("higgsfield", "down", `The API key was refused (${res.status})`);
    return status("higgsfield", "down", `Unexpected answer to the auth check (${res.status})`);
  } catch (e) {
    return status("higgsfield", "down", `Higgsfield: ${failure(e)}`);
  }
}

/** Meta's error, reduced to its code and type: its message can quote the request. */
async function metaError(res: Response) {
  const err = (await json(res))?.error as { code?: unknown; type?: unknown } | undefined;
  const code = typeof err?.code === "number" ? ` code ${err.code}` : "";
  return `${res.status}${code}${typeof err?.type === "string" ? ` ${err.type.replace(/[^A-Za-z]/g, "")}` : ""}`;
}

export async function checkMeta(f: Fetch = fetch): Promise<ProviderStatus> {
  const token = process.env.META_SYSTEM_USER_TOKEN?.trim();
  if (!token) return status("meta", "off", "META_SYSTEM_USER_TOKEN isn't set");
  // The token goes in a header, never the URL, so it can't end up in a log line
  const headers = { Authorization: `Bearer ${token}` };
  const base = `https://graph.facebook.com/${META_VERSION()}`;
  try {
    const me = await get(f, `${base}/me?fields=id`, headers);
    if (!me.ok) return status("meta", "down", `The system user token was refused (${await metaError(me)})`);
    const accounts = await get(f, `${base}/me/adaccounts?fields=account_status&limit=200`, headers);
    if (!accounts.ok) return status("meta", "down", `Token OK, but its ad accounts couldn't be listed (${await metaError(accounts)})`);
    const list = (((await json(accounts))?.data as { account_status?: number }[] | undefined) ?? []);
    if (!list.length) return status("meta", "warn", "Token OK, but it can't see any ad account");
    // account_status 1 is ACTIVE; anything else (disabled, unsettled, in review, closed) can't run ads
    const active = list.filter((a) => a.account_status === 1).length;
    const detail = `Token OK, ${list.length} ad account${list.length === 1 ? "" : "s"}${active === list.length ? "" : `, ${active} active`}`;
    return status("meta", active ? "ok" : "warn", active ? detail : `${detail}: none can run ads`);
  } catch (e) {
    return status("meta", "down", `Meta: ${failure(e)}`);
  }
}

export async function checkRenderWorker(f: Fetch = fetch): Promise<ProviderStatus> {
  const url = process.env.RENDER_WORKER_URL?.trim();
  if (!url) return status("renderWorker", "off", "RENDER_WORKER_URL isn't set, so edits can't render");
  try {
    const res = await get(f, `${url.replace(/\/$/, "")}/health`, {});
    return res.ok ? status("renderWorker", "ok", "Healthy") : status("renderWorker", "down", `Health check answered ${res.status}`);
  } catch (e) {
    return status("renderWorker", "down", `Render worker: ${failure(e)}`);
  }
}

let cache: { at: number; value: Promise<ProviderHealth> } | null = null;

/**
 * Every provider's health, checked in parallel and cached for HEALTH_TTL_MS (concurrent callers share one
 * check). `fresh` skips the cache, for a "Check again" button.
 */
export function providerHealth(opts: { fresh?: boolean; fetch?: Fetch } = {}): Promise<ProviderHealth> {
  if (!opts.fresh && cache && Date.now() - cache.at < HEALTH_TTL_MS) return cache.value;
  const f = opts.fetch ?? fetch;
  const value = Promise.all([checkMeta(f), checkHiggsfield(f), checkHeygen(f), checkRenderWorker(f)]).then(([meta, higgsfield, heygen, renderWorker]) => ({
    checkedAt: new Date().toISOString(),
    providers: { meta, higgsfield, heygen, renderWorker },
  }));
  cache = { at: Date.now(), value };
  return value;
}

/** Tests only: forget the cached result. */
export const resetProviderHealthCache = () => {
  cache = null;
};
