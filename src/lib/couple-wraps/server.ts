import "server-only";
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { BUCKET, MAX_TOTAL, PRICE_CENTS, checkUploads, cleanPage, okId, sampleUrls, type WrapPage } from "@/lib/couple-wraps/core";
import { stripe } from "@/lib/stripe";
import { supabaseAdmin } from "@/lib/supabase-admin";

// Couple wraps: saving a page, taking the payment and opening the private link. Photos and songs go straight
// from the browser to storage with one-time upload links, because our own API can't take files that big.

/** An error whose words are meant for the person building the page. */
export class WrapError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const table = () => supabaseAdmin.from("couple_wraps");
const store = () => supabaseAdmin.storage.from(BUCKET);
const hash = (key: string) => createHash("sha256").update(key).digest("hex");
const newId = () => Array.from({ length: 20 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[randomInt(31)]).join("");

/** This deployment's own address; Production's comes from APP_URL. */
export function wrapHome() {
  if (process.env.VERCEL_ENV !== "production" && process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
}
export const wrapLink = (id: string) => `${wrapHome()}/w/${id}`;

async function owned(id: unknown, key: unknown) {
  if (!okId(id) || typeof key !== "string") throw new WrapError("That page isn't here anymore.", 404);
  const { data, error } = await table().select("id, edit_hash, paid_at").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new WrapError("That page isn't here anymore.", 404);
  const a = Buffer.from(hash(key));
  const b = Buffer.from(data.edit_hash as string);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new WrapError("That page isn't here anymore.", 404);
  return { id, paid: !!data.paid_at };
}

async function stored(id: string) {
  const { data, error } = await store().list(id, { limit: 300 });
  if (error) throw error;
  return new Map((data ?? []).map((f) => [f.name, Number(f.metadata?.size ?? 0)]));
}

/** Starts a page (or opens the buyer's own) and hands back an upload link for each file that isn't stored yet. */
export async function startUploads(input: { id?: unknown; key?: unknown; files?: unknown }) {
  let files;
  try {
    files = checkUploads(input.files);
  } catch (e) {
    throw new WrapError((e as Error).message);
  }
  let id: string;
  let key: string | undefined;
  if (input.id) {
    id = (await owned(input.id, input.key)).id;
  } else {
    id = newId();
    key = randomBytes(24).toString("base64url");
    const { error } = await table().insert({ id, edit_hash: hash(key) });
    if (error) throw error;
  }
  const have = input.id ? await stored(id) : new Map<string, number>();
  const put = await Promise.all(
    files
      .filter((f) => have.get(f.name) !== f.size)
      .map(async (f) => {
        const { data, error } = await store().createSignedUploadUrl(`${id}/${f.name}`, { upsert: true });
        if (error) throw error;
        return { id: f.id, url: data.signedUrl };
      }),
  );
  return { id, key, put };
}

/** Saves the page once its files are in. Unpaid pages get a payment link; paid ones are live straight away. */
export async function savePage(input: { id?: unknown; key?: unknown; page?: unknown; agreed?: unknown }) {
  if (input.agreed !== true) throw new WrapError("Tick the box about your photos and songs first.");
  const { id, paid } = await owned(input.id, input.key);
  let clean;
  try {
    clean = cleanPage(input.page);
  } catch (e) {
    throw new WrapError((e as Error).message);
  }
  const have = await stored(id);
  const names = new Map([...have.keys()].map((n) => [n.replace(/\.\w+$/, ""), n]));
  if (clean.files.some((f) => !names.has(f))) throw new WrapError("A photo or song didn't finish uploading. Try again.", 409);
  const keep = clean.files.map((f) => names.get(f)!);
  if (keep.reduce((n, f) => n + (have.get(f) ?? 0), 0) > MAX_TOTAL) throw new WrapError("Your photos, songs and videos are too big together. Remove a few and try again.");
  const files = Object.fromEntries(clean.files.map((f) => [f, names.get(f)!]));
  const { error } = await table().update({ page: { ...clean.page, files }, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
  const gone = [...have.keys()].filter((n) => !keep.includes(n)).map((n) => `${id}/${n}`);
  if (gone.length) await store().remove(gone);
  return paid ? { link: wrapLink(id) } : { url: await checkout(id) };
}

/** Takes a page down for good, with everything uploaded for it. */
export async function deletePage(input: { id?: unknown; key?: unknown }) {
  const { id } = await owned(input.id, input.key);
  await erase(id);
  return { ok: true };
}

async function erase(id: string) {
  const names = [...(await stored(id)).keys()].map((n) => `${id}/${n}`);
  if (names.length) {
    const { error } = await store().remove(names);
    if (error) throw error;
  }
  const { error } = await table().delete().eq("id", id);
  if (error) throw error;
}

/** Clears a few pages nobody paid for within a week, so strangers' photos don't pile up. */
export async function sweepUnpaid() {
  const old = new Date(Date.now() - 7 * 86400_000).toISOString();
  const { data } = await table().select("id").is("paid_at", null).lt("updated_at", old).limit(5);
  for (const r of data ?? []) await erase(r.id as string);
}

async function checkout(id: string) {
  const session = await stripe().checkout.sessions.create({
    mode: "payment",
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: PRICE_CENTS, product_data: { name: "Couple wrap", description: "One animated page with a private link to send." } } }],
    metadata: { kind: "couple_wrap", wrap_id: id },
    payment_intent_data: { metadata: { kind: "couple_wrap", wrap_id: id } },
    success_url: `${wrapHome()}/couple-wraps/done?paid={CHECKOUT_SESSION_ID}`,
    cancel_url: `${wrapHome()}/couple-wraps?step=finish`,
  });
  if (!session.url) throw new Error("Stripe didn't return a checkout link.");
  return session.url;
}

/**
 * Opens the page for a paid checkout. Both the webhook and the thank-you page call this; repeats do nothing.
 * The payment is always read from Stripe again: people can pay in their own currency, and an event sent in an
 * older format reports that currency instead of our dollars.
 */
export async function recordWrapPayment(sessionId: string): Promise<string | null> {
  const session = await stripe().checkout.sessions.retrieve(sessionId);
  const id = session.metadata?.wrap_id;
  if (session.metadata?.kind !== "couple_wrap" || !okId(id) || session.payment_status !== "paid") return null;
  if (session.amount_total !== PRICE_CENTS || session.currency !== "usd") throw new Error(`Couple wrap checkout ${session.id} was for the wrong amount`);
  const email = session.customer_details?.email ?? null;
  const { data, error } = await table().update({ paid_at: new Date().toISOString(), stripe_session_id: session.id, email }).eq("id", id).is("paid_at", null).select("id");
  if (error) throw error;
  if (data?.length) {
    // The link also shows on the thank-you page, so a failed email never fails the payment
    if (email) await emailLink(id, email).catch((e) => console.error("couple wrap email failed", id, e));
    return id;
  }
  const { data: row } = await table().select("id").eq("id", id).maybeSingle();
  if (!row) throw new Error(`Couple wrap ${id} was paid for but isn't saved`);
  return id;
}

/** The page behind a finished checkout, for the thank-you screen. */
export async function paidWrap(sessionId: unknown) {
  if (typeof sessionId !== "string" || !/^cs_[A-Za-z0-9_]{10,120}$/.test(sessionId)) return null;
  return recordWrapPayment(sessionId);
}

async function emailLink(id: string, to: string) {
  if (!process.env.RESEND_API_KEY || !process.env.BOOKING_EMAIL_FROM) return;
  const link = wrapLink(id);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Idempotency-Key": `couple-wrap/${id}` },
    body: JSON.stringify({
      from: `Couple Wraps <${process.env.BOOKING_EMAIL_FROM}>`,
      to: [to],
      subject: "Your couple wrap is ready to send",
      text: `Your page is ready. Here's the private link:\n\n${link}\n\nAnyone with the link can open it, so only send it to them.\n\nTo change something, go back to ${wrapHome()}/couple-wraps in the same browser you made it in.\n\nAnryh Labs`,
    }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}`);
}

/** What the private link shows, or null when there's nothing to open. */
export async function openWrap(id: string) {
  if (!okId(id)) return null;
  const { data, error } = await table().select("page, paid_at").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data?.paid_at || !data.page) return null;
  const { files, ...page } = data.page as WrapPage & { files: Record<string, string> };
  const ids = Object.keys(files);
  const urls: Record<string, string> = sampleUrls(page as WrapPage);
  if (ids.length) {
    const signed = await store().createSignedUrls(ids.map((f) => `${id}/${files[f]}`), 86400);
    if (signed.error) throw signed.error;
    signed.data.forEach((s, i) => s.signedUrl && (urls[ids[i]] = s.signedUrl));
  }
  return { page: page as WrapPage, urls };
}
