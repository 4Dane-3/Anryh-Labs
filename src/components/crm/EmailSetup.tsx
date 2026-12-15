"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ExternalLink, Mail } from "lucide-react";
import { connectEmail, disconnectEmail } from "@/app/crm/settings/actions";
import { ask } from "@/components/crm/Dialogs";
import type { EmailStatus } from "@/lib/crm/email-sending";
import { EmailFromChoice } from "@/components/crm/EmailFromChoice";
import { readModes } from "@/lib/crm/email-from";
import { Badge, Button, inputClass, Label } from "@/components/dashboard/ui";
import { cn } from "@/lib/utils";

/**
 * CRM Settings → Email (and a step of /crm/setup): an agency connects its own Resend account so its info
 * emails, follow-ups and meeting invites come from its own domain. Owners set it up.
 */

const A = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a className="inline-flex items-center gap-0.5 text-brand underline-offset-2 hover:underline" href={href} target="_blank" rel="noopener noreferrer">
    {children}
    <ExternalLink className="size-3" />
  </a>
);

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="relative pl-10">
      <span className="absolute left-0 top-0 flex size-7 items-center justify-center rounded-full border border-white/20 text-[12px] font-medium text-fg-muted">{n}</span>
      <p className="pt-0.5 text-[14px] font-medium">{title}</p>
      <div className="mt-2 space-y-2 text-[13px] leading-relaxed text-fg-muted">{children}</div>
    </li>
  );
}

export function EmailSetup({ status, canManage, ownerEmail }: { status: EmailStatus; canManage: boolean; ownerEmail: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState({ apiKey: "", fromEmail: status.fromEmail ?? "", replyTo: status.replyTo ?? "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => ReturnType<typeof connectEmail>, after?: () => void) =>
    start(async () => {
      setMsg(null);
      const r = await fn();
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      setMsg(r.message ? { ok: true, text: r.message } : null);
      after?.();
      router.refresh();
    });
  const note = msg && <p className={msg.ok ? "text-[13px] text-good" : "text-[13px] text-bad"}>{msg.text}</p>;

  if (!status.ready) return <p className="text-sm text-fg-muted">Ask Anryh Labs to run migration 20270104000000_crm_agency_setup.sql first.</p>;
  const choice = (professional: string, replyTo: string | null) => (
    <div className="border-t border-white/10 pt-5">
      <EmailFromChoice professional={professional} replyTo={replyTo} noreply={status.noreply ?? null} modes={status.modes ?? readModes(null)} canManage={canManage} ready={status.choiceReady !== false} />
    </div>
  );

  if (status.home)
    return (
      <div className="space-y-5">
        <p className="text-sm text-fg-muted">Anryh Labs sends through its own Resend account, set up in Vercel{status.homeFrom ? <> (from {status.homeFrom})</> : null}.</p>
        {status.homeFrom && choice(status.homeFrom, status.homeFrom)}
      </div>
    );

  if (status.connected && !editing)
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 px-4 py-3">
          <Mail className="size-4 text-fg-muted" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm">Emails come from {status.fromEmail}</p>
            <p className="truncate text-[12px] text-fg-muted">
              Replies go to {status.replyTo || "your reply-to address in Clients → Settings"}
              {status.connectedBy ? ` · connected by ${status.connectedBy}` : ""}
            </p>
          </div>
          <Badge tone="good">Connected</Badge>
        </div>
        {note}
        {canManage && (
          <div className="flex justify-end gap-2">
            <Button variant="danger" disabled={pending} onClick={async () => (await ask({ title: "Disconnect email?", body: "Info emails, follow-ups and meeting invites stop sending until you connect again.", confirm: "Disconnect", danger: true })) && run(() => disconnectEmail())}>
              Disconnect
            </Button>
            <Button onClick={() => setEditing(true)}>Change</Button>
          </div>
        )}
        {status.fromEmail && choice(status.fromEmail, status.replyTo ?? null)}
      </div>
    );

  if (!canManage) return <p className="text-sm text-fg-muted">{status.broken ? "The email connection needs to be set up again by an owner." : "Not connected yet. An owner can connect your agency's email here."}</p>;

  return (
    <div className="space-y-5">
      {status.broken && <p className="text-[13px] text-bad">The saved key can&apos;t be read anymore. Paste it again to reconnect.</p>}
      <ol className="space-y-6">
        <Step n={1} title="Make a Resend account">
          <p>
            Your info emails, follow-ups and meeting invites go out through <A href="https://resend.com/signup">Resend</A>, from your own domain, so they land in inboxes as your agency. The free plan sends 3,000 emails a month; see <A href="https://resend.com/pricing">pricing</A> for more.
          </p>
        </Step>
        <Step n={2} title="Verify your domain">
          <p>
            In Resend, open <b className="text-fg">Domains → Add domain</b>. Use a subdomain like <code>mail.youragency.com</code> so your main inbox is unaffected. Resend shows a few DNS records (SPF, DKIM and an MX for bounces): add them where your domain is hosted (GoDaddy, Cloudflare, Google Domains, …), then wait until Resend says <b className="text-fg">Verified</b>. Usually minutes, sometimes a few hours.
          </p>
          <p>Recommended: add a DMARC record too (Resend shows one), which Gmail and Yahoo expect from bulk senders.</p>
        </Step>
        <Step n={3} title="Create an API key and connect">
          <p>
            In Resend, <b className="text-fg">API Keys → Create API key</b>. &ldquo;Sending access&rdquo; for your domain is enough. Paste it below with the address your emails come from. We send a test email to {ownerEmail} through it before saving, and store the key encrypted.
          </p>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => connectEmail(f), () => {
                setF((x) => ({ ...x, apiKey: "" }));
                setEditing(false);
              });
            }}
          >
            <div>
              <Label htmlFor="rs-key">Resend API key</Label>
              <input id="rs-key" type="password" autoComplete="off" className={cn(inputClass, "font-mono")} value={f.apiKey} onChange={(e) => setF({ ...f, apiKey: e.target.value })} placeholder={status.fromEmail ? "Saved. Paste a new one to replace it" : "re_…"} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="rs-from">Emails come from</Label>
                <input id="rs-from" type="email" className={inputClass} value={f.fromEmail} onChange={(e) => setF({ ...f, fromEmail: e.target.value })} placeholder="jordan@mail.youragency.com" />
              </div>
              <div>
                <Label htmlFor="rs-reply">Replies go to (optional)</Label>
                <input id="rs-reply" type="email" className={inputClass} value={f.replyTo} onChange={(e) => setF({ ...f, replyTo: e.target.value })} placeholder={ownerEmail} />
              </div>
            </div>
            <p className="text-[12px] text-fg-faint">The From address must be on the domain you verified. Replies go to the reply-to address, so use an inbox someone reads.</p>
            {note}
            <div className="flex justify-end gap-2">
              {status.connected && (
                <Button type="button" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              )}
              <Button type="submit" variant="primary" disabled={pending || !f.fromEmail.trim() || (!f.apiKey.trim() && !status.fromEmail)}>
                {pending ? "Sending a test email…" : (
                  <>
                    <CheckCircle2 /> Connect and send a test
                  </>
                )}
              </Button>
            </div>
          </form>
        </Step>
      </ol>
    </div>
  );
}
