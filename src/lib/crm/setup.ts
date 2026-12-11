import "server-only";
import type { CrmContext } from "@/lib/crm/agency";
import { getCallingStatus, type CallingStatus } from "@/lib/crm/calling";
import { getEmailStatus, type EmailStatus } from "@/lib/crm/email-sending";
import { getFollowUpCopy, getInfoEmailSettings } from "@/lib/crm/data";

// The steps an agency finishes on /crm/setup before its CRM opens. The page shows them and Finish checks them.

export type SetupItem = { key: "agency" | "you" | "email" | "info" | "followups" | "twilio" | "transcripts" | "notes"; label: string; done: boolean; owner: boolean };

export async function setupChecklist(ctx: CrmContext): Promise<{ items: SetupItem[]; calling: CallingStatus; email: EmailStatus; ready: boolean }> {
  const ag = ctx.agency.id;
  const [calling, email, info, followUps] = await Promise.all([getCallingStatus(ag, ctx.agency.is_home), getEmailStatus(ag, ctx.agency.is_home), getInfoEmailSettings(ag), getFollowUpCopy(ag)]);
  const items: SetupItem[] = [
    { key: "agency", label: "Name your agency", done: ctx.agency.name_set !== false, owner: true },
    // Staff helping an agency set up: the owner adds their own name when they sign in
    ...(ctx.staff ? [] : [{ key: "you" as const, label: "Add your name", done: !!ctx.member.name?.trim(), owner: false }]),
    { key: "email", label: "Connect your email (Resend)", done: email.connected, owner: true },
    { key: "info", label: "Write your info email", done: !!info.custom, owner: true },
    { key: "followups", label: "Write your follow-up emails", done: !!followUps.custom, owner: true },
    { key: "twilio", label: "Connect your Twilio number", done: calling.connected, owner: true },
    { key: "transcripts", label: "Add your ElevenLabs key (transcripts)", done: calling.transcripts, owner: true },
    { key: "notes", label: "Add your Anthropic key (call notes)", done: calling.writeUps, owner: true },
  ];
  return { items, calling, email, ready: items.every((i) => i.done) };
}

/** What new owners can send Claude (claude.ai) to be walked through the accounts and keys. No secrets in it. */
export const CLAUDE_SETUP_PROMPT = `I'm setting up my agency on the Anryh Labs CRM. It calls my clients from my own Twilio phone number, records the calls, transcribes them with ElevenLabs and writes up notes with Anthropic's API. It also sends my info emails and follow-ups through my own Resend account. Walk me through these one at a time, telling me exactly where to click, and wait for me to say "done" before the next one:

1. Create a Resend account, add a sending subdomain (like mail.myagency.com) under Domains, and add the SPF, DKIM, MX and DMARC records it shows at my domain provider. Ask me who hosts my domain's DNS so you can give exact steps, and tell me how to check it's Verified.
2. Create a Resend API key with sending access for that domain.
3. Create a Twilio account and upgrade it from a trial (add a payment method and some funds).
4. Buy a local US phone number with Voice, in my area code.
5. In Twilio Trust Hub, create a Business Profile, then a SHAKEN/STIR Trust Product with my number in it, and register CNAM so my business name shows on caller ID. Explain what each one is for and how long approval takes.
6. Find my Account SID and Auth Token on the Twilio Console home page.
7. Create an ElevenLabs account and an API key that has Speech to Text access.
8. Create an Anthropic Console account (console.anthropic.com), add credit under Billing, and create an API key.

Also tell me roughly what each service will cost per month for an agency making about 200 calls and sending a few hundred emails a month.

Important: never ask me to paste my Auth Token or any API key into this chat (Resend, Twilio, ElevenLabs or Anthropic). I'll paste those only into the CRM's setup page.`;
