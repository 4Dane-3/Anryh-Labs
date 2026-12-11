"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CheckCircle2, Circle, Copy, ExternalLink, Lock, Pencil, Sparkles } from "lucide-react";
import { finishSetup } from "@/app/crm/setup/actions";
import type { CallingStatus } from "@/lib/crm/calling";
import type { EmailStatus } from "@/lib/crm/email-sending";
import { EmailSetup } from "@/components/crm/EmailSetup";
import { InfoEmailSettingsForm, type InfoEmailCopy } from "@/components/admin/crm/InfoEmail";
import { FollowUpCopyForm, type FollowUpCopyView } from "@/components/admin/crm/FollowUps";
import type { SetupItem } from "@/lib/crm/setup";
import { CallingSetup } from "@/components/crm/CallingSetup";
import { AgencyForm, InviteForm, NameForm, SlackForm } from "@/components/crm/CrmSettingsView";
import { Badge, Button, Panel, PanelHeader } from "@/components/dashboard/ui";
import { cn } from "@/lib/utils";

/**
 * /crm/setup: what a new agency sees first. The required steps (agency name, your name, Twilio, the two keys)
 * unlock the CRM; Slack, the greeting and the team are optional. A prompt for Claude walks them through the
 * outside accounts.
 */
export function SetupView({
  agency,
  me,
  canManage,
  visiting,
  owners,
  items,
  ready,
  calling,
  email,
  infoCopy,
  followUpCopy,
  hasVoiceKey,
  slackInvite,
  prompt,
}: {
  agency: { name: string; nameSet: boolean; pending: boolean };
  me: { email: string; name: string; slack: string };
  canManage: boolean;
  visiting: boolean;
  owners: string[];
  items: SetupItem[];
  ready: boolean;
  calling: CallingStatus;
  email: EmailStatus;
  infoCopy: InfoEmailCopy;
  followUpCopy: FollowUpCopyView;
  hasVoiceKey: boolean;
  slackInvite: string | null;
  prompt: string;
}) {
  const [editor, setEditor] = useState<"info" | "followups" | null>(null);
  const done = items.filter((i) => i.done).length;
  const step = (key: SetupItem["key"]) => items.find((i) => i.key === key) ?? { done: true };
  // Staff helping set up skip "Your name" (the owner adds theirs), so the steps after it move up one
  const you = items.some((i) => i.key === "you");
  const n = (k: number) => (you || k < 2 ? k : k - 1);

  // A member: their name, then wait for an owner to finish
  if (!canManage)
    return (
      <div className="space-y-6">
        <Header title={`Welcome to ${agency.nameSet ? agency.name : "your agency"}'s CRM`} lede={agency.pending ? "Add your name while your owner finishes setting things up." : "One thing before you start: your name."} />
        <StepPanel n={1} title="Your name" done={step("you").done} description="It signs the emails you send from the CRM.">
          <NameForm initial={me.name} email={me.email} />
        </StepPanel>
        {agency.pending && (
          <Panel className="space-y-3 p-5">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Lock className="size-4 text-fg-faint" /> Waiting on {owners.length ? owners.join(" or ") : "your agency's owner"}
            </p>
            <p className="text-[13px] text-fg-muted">The CRM opens for everyone once they&apos;ve connected calling. Here&apos;s where it stands:</p>
            <Checklist items={items.filter((i) => i.owner)} />
          </Panel>
        )}
      </div>
    );

  return (
    <div className="space-y-6">
      <Header
        title="Set up your CRM"
        lede={
          visiting
            ? "You're helping this agency set up. Everything here is saved to their CRM."
            : "Finish these steps to open your CRM. Calls go out on your own Twilio number, and each call is recorded, transcribed and written up into notes and tasks. Plan on about 30 minutes, plus a few days for Twilio's caller ID approval (you can call meanwhile)."
        }
      />

      <Panel className="space-y-4 p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-medium">
            {done} of {items.length} required steps done
          </p>
          {ready && <Badge tone="good">Ready</Badge>}
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-brand transition-[width] duration-500" style={{ width: `${(done / items.length) * 100}%` }} />
        </div>
        <Checklist items={items} />
      </Panel>

      <ClaudeHelp prompt={prompt} />

      <StepPanel n={1} title="Your agency's name" done={step("agency").done} description="Your emails, invites and booking page go out under it.">
        <AgencyForm initial={agency.nameSet ? agency.name : ""} canManage />
      </StepPanel>

      {you && (
        <StepPanel n={2} title="Your name" done={step("you").done} description="It signs the emails you send from the CRM.">
          <NameForm initial={me.name} email={me.email} />
        </StepPanel>
      )}

      <StepPanel n={n(3)} title="Your email" done={step("email").done} description="Info emails, follow-ups and meeting invites go out from your own domain through Resend.">
        <EmailSetup status={email} canManage ownerEmail={me.email} />
      </StepPanel>

      <StepPanel n={n(4)} title="What your emails say" done={step("info").done && step("followups").done} description="The email you send after a call, and the follow-ups that go out after it. The ones in the CRM are Anryh Labs' samples, so write your own.">
        <div className="grid gap-3 sm:grid-cols-2">
          <CopyCard done={step("info").done} title="Info email" body="Sent after a call: who you are, what you do, and a link to book a time." onEdit={() => setEditor("info")} />
          <CopyCard done={step("followups").done} title="Follow-up emails" body="Start on their own after the info email: every 2 days, up to 6, until they book or unsubscribe." onEdit={() => setEditor("followups")} />
        </div>
        <InfoEmailSettingsForm open={editor === "info"} onClose={() => setEditor(null)} copy={infoCopy} />
        <FollowUpCopyForm open={editor === "followups"} onClose={() => setEditor(null)} copy={followUpCopy} />
      </StepPanel>

      <StepPanel
        n={n(5)}
        title="Calling, transcripts and call notes"
        done={step("twilio").done && step("transcripts").done && step("notes").done}
        description="Connect your Twilio number, then add the keys that transcribe calls and write them up. Each service bills you directly."
      >
        <CallingSetup status={calling} canManage hasVoiceKey={hasVoiceKey} />
      </StepPanel>

      <Panel>
        <PanelHeader title="Optional" description="Do these now or later in Settings." />
        <div className="space-y-6 p-5">
          <SlackForm initial={me.slack} home={visiting} invite={slackInvite} />
          <div className="space-y-2 border-t border-white/10 pt-5">
            <p className="text-sm font-medium">Invite your team</p>
            <p className="text-[12px] text-fg-faint">They get a sign-in link. Until you finish setup, they&apos;ll see a page that says you&apos;re still setting up.</p>
            <InviteForm />
          </div>
        </div>
      </Panel>

      <Finish ready={ready} remaining={items.filter((i) => !i.done)} />
    </div>
  );
}

function CopyCard({ done, title, body, onEdit }: { done: boolean; title: string; body: string; onEdit: () => void }) {
  return (
    <div className={cn("flex flex-col gap-3 rounded-xl border p-4", done ? "border-good/30" : "border-white/10")}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{title}</p>
        {done ? <Badge tone="good">Written</Badge> : <Badge tone="neutral">Sample</Badge>}
      </div>
      <p className="flex-1 text-[13px] text-fg-muted">{body}</p>
      <Button size="sm" variant={done ? "secondary" : "primary"} onClick={onEdit}>
        <Pencil /> {done ? "Edit" : "Write yours"}
      </Button>
    </div>
  );
}

function Header({ title, lede }: { title: string; lede: string }) {
  return (
    <div className="space-y-2 pt-2">
      <p className="font-mono text-[11px] uppercase tracking-wider text-brand">CRM setup</p>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="max-w-2xl text-[14px] leading-relaxed text-fg-muted">{lede}</p>
    </div>
  );
}

function Checklist({ items }: { items: SetupItem[] }) {
  return (
    <ul className="grid gap-1.5 sm:grid-cols-2">
      {items.map((i) => (
        <li key={i.key} className={cn("flex items-center gap-2 text-[13px]", i.done ? "text-fg" : "text-fg-muted")}>
          {i.done ? <CheckCircle2 className="size-4 shrink-0 text-good" /> : <Circle className="size-4 shrink-0 text-fg-faint" />}
          {i.label}
        </li>
      ))}
    </ul>
  );
}

function StepPanel({ n, title, description, done, children }: { n: number; title: string; description: string; done: boolean; children: React.ReactNode }) {
  return (
    <Panel id={`setup-${n}`} className="scroll-mt-24">
      <div className="flex items-start gap-3 border-b border-white/10 px-5 py-4">
        <span className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border text-[12px] font-semibold", done ? "border-good/40 bg-good/15 text-good" : "border-brand/50 text-brand")}>{done ? <Check className="size-4" /> : n}</span>
        <div className="min-w-0">
          <p className="text-[15px] font-semibold">{title}</p>
          <p className="text-[13px] text-fg-muted">{description}</p>
        </div>
      </div>
      <div className="p-5">{children}</div>
    </Panel>
  );
}

function ClaudeHelp({ prompt }: { prompt: string }) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <Panel className="space-y-3 border-brand/30 p-5">
      <div className="flex items-start gap-3">
        <Sparkles className="mt-0.5 size-5 shrink-0 text-brand" />
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium">Want a hand? Ask Claude to walk you through it</p>
          <p className="text-[13px] text-fg-muted">Send this prompt to Claude and it&apos;ll guide you through Resend, Twilio, ElevenLabs and Anthropic one step at a time. Paste your keys only here in the CRM, never into the chat.</p>
        </div>
      </div>
      {open && <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl border border-white/10 bg-black/20 p-4 font-sans text-[12.5px] leading-relaxed text-fg-muted">{prompt}</pre>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={() => setOpen((o) => !o)}>
          {open ? "Hide prompt" : "Show prompt"}
        </Button>
        <Button
          size="sm"
          onClick={async () => {
            await navigator.clipboard.writeText(prompt);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy prompt"}
        </Button>
        <a href={`https://claude.ai/new?q=${encodeURIComponent(prompt)}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-2 rounded-lg bg-brand px-3 text-[13px] font-medium text-brand-fg hover:bg-brand/90 [&_svg]:size-4">
          Open in Claude <ExternalLink />
        </a>
      </div>
    </Panel>
  );
}

function Finish({ ready, remaining }: { ready: boolean; remaining: SetupItem[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Panel className="flex flex-wrap items-center justify-between gap-3 p-5">
      <p className="text-[13px] text-fg-muted">{ready ? "All set. Your CRM is ready." : `Still to do: ${remaining.map((i) => i.label.charAt(0).toLowerCase() + i.label.slice(1)).join(", ")}.`}</p>
      {error && <p className="w-full text-[13px] text-bad">{error}</p>}
      <Button
        variant="primary"
        disabled={!ready || pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await finishSetup();
            if (!r.ok) return setError(r.error);
            router.push("/crm/clients");
            router.refresh();
          })
        }
      >
        {pending ? "Opening…" : "Finish setup and open my CRM"}
      </Button>
    </Panel>
  );
}
