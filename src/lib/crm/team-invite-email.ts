import { plainEmail } from "@/lib/crm/plain-email";

// The email that adds someone to an agency's CRM. Its link opens /auth/join, a page with a "Sign in" button
// that uses Supabase's one-time token. We send it ourselves: Supabase's own invite email links somewhere our
// sign-in can't read, and its free mail allows only a few an hour. Pure.

export const JOIN_TYPES = ["invite", "magiclink"] as const;
export type JoinType = (typeof JOIN_TYPES)[number];

export const joinUrl = (appUrl: string, tokenHash: string, type: JoinType, next = "/crm") => `${appUrl}/auth/join?${new URLSearchParams({ token_hash: tokenHash, type, next })}`;

export function teamInviteEmail(input: { name?: string | null; inviter?: string | null; agency?: string | null; joinUrl: string; loginUrl: string }) {
  const first = input.name?.trim().split(/\s+/)[0] || null;
  const who = input.inviter?.trim() || null;
  const agency = input.agency?.trim() || null;
  const owns = agency ? (agency.endsWith("s") ? `${agency}'` : `${agency}'s`) : null;
  const subject = agency ? `${who ? `${who} added you` : "You're invited"} to ${owns} CRM` : "Your CRM is ready";
  const lead = agency
    ? `${who ?? "Your team"} added you to ${owns} CRM, where the team keeps its clients, calls and calendar.`
    : `${who ?? "Anryh Labs"} set up a CRM for you. When you sign in, it walks you through the setup first.`;
  return plainEmail({
    subject,
    blocks: [
      { p: first ? `Hi ${first},` : "Hi," },
      { p: lead },
      { link: "Sign in to the CRM", url: input.joinUrl },
      { p: `No password needed. The link expires after a while. If it has, go to ${input.loginUrl} and enter this email address, and we'll send you a fresh one.` },
    ],
  });
}
