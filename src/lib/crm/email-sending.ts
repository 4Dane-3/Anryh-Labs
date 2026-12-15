import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { openSecret, sealSecret } from "@/lib/crm/secrets";
import { homeAgencyId } from "@/lib/crm/calling";
import { domainOf, noreplyProblem, readModes, type FromModes } from "@/lib/crm/email-from";

// Who sends an agency's CRM emails (info email, follow-ups, meeting invites). Anryh Labs: our Resend account
// (RESEND_API_KEY), from a person clients can reply to (CRM_FROM_EMAIL, default HOME_CRM_FROM). Every other agency connects its own Resend account
// and a From address on a domain it verified there (CRM Settings → Email, and a step of /crm/setup), so its
// emails come from its own domain and its sending reputation is its own.

const RESEND = "https://api.resend.com";
const EMAIL = /^[^@\s<>"]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

/**
 * Anryh Labs' CRM emails come from Dane's own inbox (Google Workspace), not a no-reply address, so prospects
 * can just hit reply. anryhlabs.com is verified in our Resend account. BOOKING_EMAIL_FROM stays for the
 * booking, roofing and Migz emails.
 */
export const HOME_CRM_FROM = "dane@anryhlabs.com";
export const homeCrmFrom = () => process.env.CRM_FROM_EMAIL?.trim() || HOME_CRM_FROM;
/** Suggested no-reply address: noreply@ the professional address's domain */
export const suggestNoreply = (professional: string) => `noreply@${domainOf(professional)}`;

export type EmailSender = {
  apiKey: string;
  /** For emails clients can reply to (follow-ups, meeting invites) */
  from: string;
  /** For the info email (the same From address) */
  infoFrom: string;
  /** Where replies go (else the CRM settings' reply-to). Anryh Labs: the From address itself. */
  replyTo: string | null;
  /** The agency's no-reply address, when it added one */
  noreply: string | null;
  /** Which address each kind of email comes from */
  modes: FromModes;
  home: boolean;
};

/** The agency's choice of address per kind of email. Before migration 20270107000000: all professional, no no-reply. */
async function fromChoice(agencyId: string | null | undefined): Promise<{ noreply: string | null; modes: FromModes }> {
  const q = supabaseAdmin.from("crm_agencies").select("email_noreply, email_from_modes");
  const { data, error } = await (agencyId ? q.eq("id", agencyId) : q.eq("is_home", true)).maybeSingle();
  if (error || !data) return { noreply: null, modes: readModes(null) };
  return { noreply: (data.email_noreply as string | null) ?? null, modes: readModes(data.email_from_modes) };
}

type Row = { agency_id: string; api_key_enc: string; from_email: string; reply_to: string | null; verified_at: string | null; connected_by: string | null; updated_at: string };

function homeSender(choice: { noreply: string | null; modes: FromModes } = { noreply: null, modes: readModes(null) }): EmailSender | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return null;
  const from = homeCrmFrom();
  return { apiKey, from, infoFrom: from, replyTo: from, home: true, ...choice };
}

/** How this agency sends email, or why it can't yet. A missing agency id is Anryh Labs (older rows). */
export async function senderFor(agencyId: string | null | undefined): Promise<{ ok: true; sender: EmailSender } | { ok: false; reason: string }> {
  const home = await homeAgencyId();
  if (!agencyId || agencyId === home) {
    const s = homeSender(await fromChoice(home ?? agencyId));
    return s ? { ok: true, sender: s } : { ok: false, reason: "Email isn't set up: add RESEND_API_KEY." };
  }
  const { data } = await supabaseAdmin.from("crm_agency_email").select("api_key_enc, from_email, reply_to, verified_at").eq("agency_id", agencyId).maybeSingle();
  const apiKey = openSecret(data?.api_key_enc as string | undefined);
  if (!data || !apiKey || !data.verified_at) return { ok: false, reason: "Your agency's email isn't connected yet. An owner can connect Resend in Settings → Email." };
  return { ok: true, sender: { apiKey, from: data.from_email, infoFrom: data.from_email, replyTo: data.reply_to, home: false, ...(await fromChoice(agencyId)) } };
}

export type EmailStatus = {
  ready: boolean;
  home: boolean;
  connected: boolean;
  fromEmail?: string;
  replyTo?: string | null;
  connectedBy?: string | null;
  updatedAt?: string;
  broken?: boolean;
  homeFrom?: string;
  /** The no-reply address and which address each kind of email uses */
  noreply?: string | null;
  modes?: FromModes;
  /** False until migration 20270107000000 has run */
  choiceReady?: boolean;
};

async function choiceStatus(agencyId: string) {
  const { error } = await supabaseAdmin.from("crm_agencies").select("email_noreply").eq("id", agencyId).maybeSingle();
  return { ...(await fromChoice(agencyId)), choiceReady: !error };
}

export async function getEmailStatus(agencyId: string, isHome: boolean): Promise<EmailStatus> {
  if (isHome) return { ready: true, home: true, connected: !!homeSender(), homeFrom: homeCrmFrom(), ...(await choiceStatus(agencyId)) };
  const { data, error } = await supabaseAdmin.from("crm_agency_email").select("*").eq("agency_id", agencyId).maybeSingle();
  if (error) return { ready: false, home: false, connected: false };
  if (!data) return { ready: true, home: false, connected: false };
  const r = data as Row;
  const broken = !openSecret(r.api_key_enc);
  return { ready: true, home: false, connected: !broken && !!r.verified_at, broken, fromEmail: r.from_email, replyTo: r.reply_to, connectedBy: r.connected_by, updatedAt: r.updated_at, ...(await choiceStatus(agencyId)) };
}

/** Saves the no-reply address and which address each kind of email comes from. */
export async function saveFromChoice(input: { agencyId: string; isHome: boolean; noreply: string; modes: unknown }): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const modes = readModes(input.modes);
  const status = await getEmailStatus(input.agencyId, input.isHome);
  const professional = status.home ? status.homeFrom : status.connected ? status.fromEmail : undefined;
  if (!professional) return { ok: false, error: "Connect your email first, then choose which address sends what." };
  const noreply = input.noreply.trim().toLowerCase() || null;
  if (noreply) {
    const problem = noreplyProblem(noreply, professional);
    if (problem) return { ok: false, error: problem };
  }
  const usesNoreply = Object.values(modes).includes("noreply");
  if (usesNoreply && !noreply) return { ok: false, error: `Add a no-reply address (like ${suggestNoreply(professional)}) to send from it.` };
  const { error } = await supabaseAdmin.from("crm_agencies").update({ email_noreply: noreply, email_from_modes: modes }).eq("id", input.agencyId);
  if (error) return { ok: false, error: /email_noreply|email_from_modes/.test(error.message) ? "Ask Anryh Labs to run migration 20270107000000_crm_email_from.sql." : "Couldn't save." };
  return { ok: true, message: usesNoreply ? `Saved. Some emails now come from ${noreply}. Replies to those aren't collected, and your copy still goes to your inbox.` : `Saved. Every CRM email comes from ${professional}.` };
}

async function resend(key: string, method: "GET" | "POST", path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  try {
    const res = await fetch(`${RESEND}${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    return { status: res.status, json: ((await res.json().catch(() => ({}))) ?? {}) as Record<string, unknown> };
  } catch {
    return { status: 0, json: { message: "Couldn't reach Resend. Try again in a minute." } };
  }
}

/**
 * Connects an agency's Resend account: checks the domain is verified (when the key can list domains), then
 * sends a test email to the owner through it. Only a key that just sent an email is saved.
 */
export async function connectResend(input: { agencyId: string; apiKey: string; fromEmail: string; replyTo: string; testTo: string; agencyName: string; by: string }): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const prev = await supabaseAdmin.from("crm_agency_email").select("api_key_enc").eq("agency_id", input.agencyId).maybeSingle();
  // A blank key keeps the saved one (changing the address only)
  const key = input.apiKey.trim() || openSecret(prev.data?.api_key_enc as string | undefined) || "";
  const from = input.fromEmail.trim().toLowerCase();
  const replyTo = input.replyTo.trim().toLowerCase() || null;
  if (!/^re_[A-Za-z0-9_]{10,}$/.test(key)) return { ok: false, error: "Paste your Resend API key. It starts with re_ (Resend → API Keys → Create API key)." };
  if (!EMAIL.test(from)) return { ok: false, error: "Add the address your emails come from, like jordan@mail.youragency.com." };
  if (replyTo && !EMAIL.test(replyTo)) return { ok: false, error: "The reply-to address doesn't look right." };
  const domain = from.split("@")[1];
  if (/^(gmail|googlemail|yahoo|outlook|hotmail|icloud|aol|proton(mail)?)\./.test(domain)) return { ok: false, error: `You can't send from a ${domain} address through Resend. Use an address on your agency's own domain (verify it in Resend first).` };
  const ours = [process.env.BOOKING_EMAIL_FROM, homeCrmFrom()].map((a) => a?.split("@")[1]?.replace(/>$/, "").toLowerCase()).filter(Boolean) as string[];
  if (ours.some((d) => domain === d || domain.endsWith(`.${d}`))) return { ok: false, error: "That's Anryh Labs' sending domain. Use your agency's own domain." };

  // A full-access key can list domains, so we can say exactly what's wrong; a sending-only key can't (fine)
  const domains = await resend(key, "GET", "/domains");
  if (domains.status === 0) return { ok: false, error: String(domains.json.message) };
  if (domains.status === 200) {
    const list = ((domains.json.data as { name: string; status: string }[] | undefined) ?? []).map((d) => ({ name: d.name.toLowerCase(), status: d.status }));
    const match = list.find((d) => d.name === domain) ?? list.find((d) => domain.endsWith(`.${d.name}`));
    if (!match) return { ok: false, error: `${domain} isn't in your Resend account. Add it under Resend → Domains and add the DNS records it shows, then try again.` };
    if (match.status !== "verified") return { ok: false, error: `${match.name} isn't verified in Resend yet (it says “${match.status}”). Add the DNS records Resend shows at your domain provider, wait for it to say Verified, then try again.` };
  } else if (domains.status === 400 || domains.status === 401 || domains.status === 403) {
    const name = String(domains.json.name ?? "");
    if (name !== "restricted_api_key") return { ok: false, error: "Resend didn't accept that API key. Copy it again from Resend → API Keys." };
  }

  const test = await resend(key, "POST", "/emails", {
    from: `${input.agencyName.replace(/[<>"]/g, "")} <${from}>`,
    to: [input.testTo],
    ...(replyTo ? { reply_to: replyTo } : {}),
    subject: "Your CRM email is connected",
    text: `This is a test from your CRM. Info emails, follow-ups and meeting invites will now come from ${from}${replyTo ? `, and replies go to ${replyTo}` : ""}.\n\nIf this landed in spam, mark it "Not spam" and check that your domain's SPF, DKIM and DMARC records are set (Resend → Domains).`,
  });
  if (test.status !== 200 && test.status !== 201) {
    const msg = String(test.json.message ?? `Resend said ${test.status}`);
    if (/not verified|verify a domain/i.test(msg)) return { ok: false, error: `${domain} isn't verified in Resend yet. Add the DNS records Resend shows under Domains, wait for Verified, then try again.` };
    if (test.status === 401 || test.status === 403) return { ok: false, error: `Resend wouldn't send with that key: ${msg}` };
    return { ok: false, error: `The test email didn't send: ${msg}` };
  }

  const { error } = await supabaseAdmin.from("crm_agency_email").upsert(
    { agency_id: input.agencyId, api_key_enc: sealSecret(key), from_email: from, reply_to: replyTo, verified_at: new Date().toISOString(), connected_by: input.by, updated_at: new Date().toISOString() },
    { onConflict: "agency_id" },
  );
  if (error) return { ok: false, error: /crm_agency_email/.test(error.message) ? "Ask Anryh Labs to run migration 20270104000000_crm_agency_setup.sql." : "Couldn't save the connection." };
  return { ok: true, message: `Connected. A test email went to ${input.testTo}. Your CRM emails now come from ${from}.` };
}

export async function disconnectResend(agencyId: string): Promise<boolean> {
  const { error } = await supabaseAdmin.from("crm_agency_email").delete().eq("agency_id", agencyId);
  return !error;
}
