// What someone types on the "for agencies" waitlist form, checked the same way on every submit. Pure.

export type WaitlistEntry = { email: string; name: string; agency: string | null; wants: string | null };

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function parseWaitlist(input: unknown): { ok: true; entry: WaitlistEntry } | { ok: false; error: string } {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const name = text(o.name, 100);
  const email = (typeof o.email === "string" ? o.email : "").trim().toLowerCase();
  if (!name) return { ok: false, error: "add your name." };
  if (email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(email)) return { ok: false, error: "check your email address." };
  return { ok: true, entry: { email, name, agency: text(o.agency, 120) || null, wants: text(o.wants, 500) || null } };
}
