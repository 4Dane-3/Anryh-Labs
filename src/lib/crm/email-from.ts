// Which address a CRM email comes from, and where replies and the sender's copy go. Pure, so it's unit-tested.
// Professional: a person's address; replies come back to it (or the agency's reply-to). No-reply: an address
// nobody reads, with no reply-to; the agency still gets its hidden copy at the professional inbox.

export const EMAIL_KINDS = ["info", "followups", "meetings"] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];
export type FromMode = "professional" | "noreply";
export type FromModes = Record<EmailKind, FromMode>;

export const EMAIL_KIND_LABEL: Record<EmailKind, string> = {
  info: "Info emails",
  followups: "Follow-up emails",
  meetings: "Meeting invites and reminders",
};

export const ADDRESS = /^[^@\s<>"]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
export const domainOf = (address: string) => address.trim().toLowerCase().split("@")[1] ?? "";

/** Reads stored modes, defaulting anything missing or unknown to professional. */
export function readModes(raw: unknown): FromModes {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(EMAIL_KINDS.map((k) => [k, r[k] === "noreply" ? "noreply" : "professional"])) as FromModes;
}

export type Addressing = { from: string; replyTo: string | null; copyTo: string | null; mode: FromMode };

export function addressFor(
  sender: { from: string; replyTo: string | null; noreply: string | null; modes: FromModes },
  kind: EmailKind,
  settingsReplyTo?: string | null,
): Addressing {
  const replies = sender.replyTo || settingsReplyTo?.trim() || null;
  if (sender.modes[kind] === "noreply" && sender.noreply)
    return { from: sender.noreply, replyTo: null, copyTo: replies || sender.from, mode: "noreply" };
  return { from: sender.from, replyTo: replies, copyTo: replies || sender.from, mode: "professional" };
}

/** Why a no-reply address can't be used with this professional address, or null when it's fine. */
export function noreplyProblem(noreply: string, professional: string) {
  const n = noreply.trim().toLowerCase();
  if (!ADDRESS.test(n)) return "The no-reply address doesn't look right, like noreply@youragency.com.";
  if (n === professional.trim().toLowerCase()) return "Use a different address from your professional one, like noreply@" + domainOf(professional) + ".";
  if (domainOf(n) !== domainOf(professional)) return `The no-reply address must be on ${domainOf(professional)}, the domain your emails are verified on.`;
  return null;
}
