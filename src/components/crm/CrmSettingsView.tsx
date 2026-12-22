"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Phone, Trash2, UserPlus } from "lucide-react";
import { connectVoice, disconnectVoice, inviteMember, removeMember, saveAgencyName, saveMyName, saveMySlack, setMemberRole } from "@/app/crm/settings/actions";
import { ask } from "@/components/crm/Dialogs";
import type { AgencyVoice } from "@/lib/crm/voice";
import type { CallingStatus } from "@/lib/crm/calling";
import { ScriptUpload, type ScriptView } from "@/components/crm/ScriptUpload";
import { ObjectionPlaybook, type PlaybookView } from "@/components/crm/ObjectionPlaybook";
import { CallingSetup } from "@/components/crm/CallingSetup";
import { EmailSetup } from "@/components/crm/EmailSetup";
import type { EmailStatus } from "@/lib/crm/email-sending";
import { Badge, Button, inputClass, Label, Panel, PanelHeader } from "@/components/dashboard/ui";
import { selectClass } from "@/components/admin/crm/shared";
import { AccessEditor, AccessLine } from "@/components/crm/AccessEditor";
import { AvatarForm } from "@/components/crm/AvatarForm";
import { PersonAvatar } from "@/components/crm/PersonAvatar";
import type { MemberAccessView } from "@/lib/crm/access-view";

type Member = MemberAccessView;

export function CrmSettingsView({ me, agency, canManage, home, slackInvite, voice, calling, email, playbook, script, visiting, members, omni = false }: { me: { id: string; email: string; name: string | null; slack: string; avatar?: string | null }; agency: { name: string; fromName: string }; canManage: boolean; home: boolean; slackInvite: string | null; voice: AgencyVoice; calling: CallingStatus; email: EmailStatus; playbook: PlaybookView; script: ScriptView; visiting: boolean; members: Member[]; omni?: boolean }) {
  return (
    <div className="space-y-6">
      {/* Two even columns on wide screens (panels flow top to bottom, no gaps); one on phones */}
      <div className="gap-6 xl:columns-2 [&>section]:mb-6 [&>section]:break-inside-avoid [&>section:last-child]:mb-0">
      <Panel id="you" className="scroll-mt-24">
        <PanelHeader title="You" description={visiting ? "Your own name, from your agency. It signs what you send while you're helping here." : "Your name signs the emails you send: the info email and your follow-ups."} />
        <div className="p-5">
          <div className="mb-5 border-b border-white/10 pb-5">
            <AvatarForm name={me.name} email={me.email} avatar={me.avatar ?? null} />
          </div>
          <NameForm initial={me.name ?? ""} email={me.email} />
          <div className="mt-5 border-t border-white/10 pt-5">
            <SlackForm initial={me.slack} home={home || visiting} invite={slackInvite} />
          </div>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Agency" description="Emails, invites and the booking page go out under this name." />
        <div className="p-5">
          <AgencyForm initial={agency.name} canManage={canManage} />
        </div>
      </Panel>

      <Panel id="email" className="scroll-mt-24">
        <PanelHeader title="Email" description="Your info emails, follow-ups and meeting invites go out from your own domain through Resend." />
        <div className="p-5">
          <EmailSetup status={email} canManage={canManage} ownerEmail={me.email} />
        </div>
      </Panel>

      <Panel id="calling" className="scroll-mt-24">
        <PanelHeader title="Calling" description="Call clients from the CRM on your own number. Calls are recorded, transcribed and written up into notes and tasks, and callbacks go to voicemail." />
        <div className="p-5">
          <CallingSetup status={calling} canManage={canManage} hasVoiceKey={voice.connected} />
        </div>
      </Panel>

      <Panel id="call-script" className="scroll-mt-24">
        <PanelHeader title="Call script" description="Upload the script you use on the phone. On calls from the CRM, the coach follows its plan and gives you a stronger version of each line, built on what they just said." />
        <div className="p-5">
          <ScriptUpload use="phone" saved={script} home={home} canEdit={canManage} />
        </div>
      </Panel>

      <Panel id="objections" className="scroll-mt-24">
        <PanelHeader title="Objection coach" description="Listens while you're on a call from the CRM. When they push back, it shows what to say and how to handle it, using these answers. Write them the way you'd say them. Anything you write here about how a call should go, like how to open, beats the call script." />
        <div className="p-5">
          <ObjectionPlaybook saved={playbook} home={home} canManage={canManage} />
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Voice demo calls" description="Your own ElevenLabs agent calls a prospect while you're on the phone with them, so they hear it for themselves." />
        <div className="p-5">
          {home ? (
            <p className="text-sm text-fg-muted">
              Anryh Labs&apos; demo calls use Emma, already set up. Press Demo call in the sidebar, or on a client&apos;s page.
            </p>
          ) : (
            <VoiceForm voice={voice} canManage={canManage} />
          )}
        </div>
      </Panel>
      </div>

      <Panel id="team" className="scroll-mt-24">
        <PanelHeader title="Team" description="Everyone who can sign in to this CRM. They all see the same clients and calendar. Access sets which tabs each person opens and what they can do." />
        <div className="space-y-4 p-5">
          {omni && (
            <Link href="/admin/access" className="block text-[13px] text-brand underline-offset-2 hover:underline">
              Everyone&apos;s access, in every agency →
            </Link>
          )}
          <ul className="divide-y divide-white/10 rounded-xl border border-white/10">
            {members.map((m) => (
              <MemberRow key={m.id} m={m} me={m.id === me.id} canManage={canManage} />
            ))}
          </ul>
          {canManage && <InviteForm />}
        </div>
      </Panel>
    </div>
  );
}

function useSave() {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>, after?: () => void) =>
    start(async () => {
      setMsg(null);
      const r = await fn();
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      setMsg(r.message ? { ok: true, text: r.message } : null);
      after?.();
      router.refresh();
    });
  const note = msg && <p className={msg.ok ? "text-[13px] text-good" : "text-[13px] text-bad"}>{msg.text}</p>;
  return { run, pending, note };
}

export function NameForm({ initial, email }: { initial: string; email: string }) {
  const [name, setName] = useState(initial);
  const { run, pending, note } = useSave();
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveMyName(name));
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="me-name">Your name</Label>
          <input id="me-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Jordan Lee" />
        </div>
        <div>
          <Label htmlFor="me-email">Signed in as</Label>
          <input id="me-email" className={inputClass} value={email} readOnly disabled />
        </div>
      </div>
      <p className="text-[12px] text-fg-faint">Shows as &ldquo;Best, {name.trim() || "your name"}&rdquo; and on the From line: &ldquo;{name.trim() || "Your name"} at your agency&rdquo;.</p>
      {note}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={pending || !name.trim() || name.trim() === initial}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}

export function SlackForm({ initial, home, invite }: { initial: string; home: boolean; invite: string | null }) {
  const [id, setId] = useState(initial);
  const { run, pending, note } = useSave();
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveMySlack(id));
      }}
    >
      <Label htmlFor="me-slack">Slack member ID</Label>
      {invite && (
        <p className="text-[13px] text-fg-muted">
          1.{" "}
          <a className="underline" href={invite} target="_blank" rel="noopener noreferrer">
            Join the Anryh Labs Slack
          </a>{" "}
          (free). 2. Paste your member ID from there below. Migz DMs you privately: no one else there sees your pings.
        </p>
      )}
      <input id="me-slack" className={`${inputClass} font-mono`} value={id} onChange={(e) => setId(e.target.value)} placeholder="U04ABCD1234" />
      <p className="text-[12px] text-fg-faint">
        Migz DMs you when a callback is set and an hour before it, when an info email goes out, when someone books a call, and when a client confirms or can&apos;t make a meeting.
        {home ? " Anryh Labs' alert channel still gets them too." : ""} In Slack, click your profile picture → Profile → ⋮ → Copy member ID. Leave it empty to turn pings off.
      </p>
      {note}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={pending || id.trim() === initial}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}

function VoiceForm({ voice, canManage }: { voice: AgencyVoice; canManage: boolean }) {
  const [f, setF] = useState({ apiKey: "", agentId: voice.agentId ?? "", phoneNumberId: voice.phoneNumberId ?? "" });
  const [editing, setEditing] = useState(!voice.connected);
  const { run, pending, note } = useSave();
  if (!voice.ready) return <p className="text-sm text-fg-muted">Run migration 20261227000000_crm_agency_voice_slack.sql first.</p>;
  if (voice.connected && !editing)
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 px-4 py-3">
          <Phone className="size-4 text-fg-muted" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm">{voice.agentName || voice.agentId}</p>
            <p className="truncate text-[12px] text-fg-muted">
              Calls from {voice.phoneNumber ?? voice.phoneNumberId} · {voice.provider === "sip_trunk" ? "SIP trunk" : "Twilio"}
            </p>
          </div>
          <Badge tone="good">Connected</Badge>
        </div>
        <p className="text-[12px] text-fg-faint">Use the Demo call button on any client&apos;s page. Only call people who said yes.</p>
        {note}
        {canManage && (
          <div className="flex justify-end gap-2">
            <Button variant="danger" disabled={pending} onClick={async () => (await ask({ title: "Disconnect ElevenLabs?", body: "Your API key is deleted and demo calls stop until you reconnect.", confirm: "Disconnect", danger: true })) && run(() => disconnectVoice(), () => setEditing(true))}>
              Disconnect
            </Button>
            <Button onClick={() => setEditing(true)}>Change</Button>
          </div>
        )}
      </div>
    );
  if (!canManage) return <p className="text-sm text-fg-muted">{voice.broken ? "The ElevenLabs connection needs to be set up again by an owner." : "Not connected yet. An owner can connect your agency's ElevenLabs agent here."}</p>;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => connectVoice(f), () => {
          setF((x) => ({ ...x, apiKey: "" }));
          setEditing(false);
        });
      }}
    >
      {voice.broken && <p className="text-[13px] text-bad">The saved key can&apos;t be read anymore. Paste it again to reconnect.</p>}
      <div>
        <Label htmlFor="el-key">ElevenLabs API key</Label>
        <input id="el-key" type="password" autoComplete="off" className={`${inputClass} font-mono`} value={f.apiKey} onChange={(e) => setF({ ...f, apiKey: e.target.value })} placeholder={voice.connected ? "Saved. Paste a new one to replace it" : "sk_…"} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="el-agent">Agent ID</Label>
          <input id="el-agent" className={`${inputClass} font-mono`} value={f.agentId} onChange={(e) => setF({ ...f, agentId: e.target.value })} placeholder="agent_…" />
        </div>
        <div>
          <Label htmlFor="el-phone">Phone number ID</Label>
          <input id="el-phone" className={`${inputClass} font-mono`} value={f.phoneNumberId} onChange={(e) => setF({ ...f, phoneNumberId: e.target.value })} placeholder="phnum_…" />
        </div>
      </div>
      <div className="space-y-1 text-[12px] text-fg-faint">
        <p>In ElevenLabs: build your agent under Agents, import a Twilio or SIP number under Phone Numbers, and make an API key under Developers → API Keys. We check all three with ElevenLabs before saving. The key is stored encrypted and never shown again.</p>
        <p>
          Each call fills these in your agent&apos;s prompt: <code>{"{{first_name}}"}</code> <code>{"{{company}}"}</code> <code>{"{{city}}"}</code> <code>{"{{interest}}"}</code> <code>{"{{caller_name}}"}</code> <code>{"{{agency_name}}"}</code>.
        </p>
      </div>
      {note}
      <div className="flex justify-end gap-2">
        {voice.connected && <Button type="button" onClick={() => setEditing(false)}>Cancel</Button>}
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Checking with ElevenLabs…" : "Connect"}
        </Button>
      </div>
    </form>
  );
}

export function AgencyForm({ initial, canManage }: { initial: string; canManage: boolean }) {
  const [name, setName] = useState(initial);
  const { run, pending, note } = useSave();
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveAgencyName(name));
      }}
    >
      <div>
        <Label htmlFor="ag-name">Agency name</Label>
        <input id="ag-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} disabled={!canManage} />
        {!canManage && <p className="mt-1 text-[12px] text-fg-faint">Only owners can rename the agency.</p>}
      </div>
      {note}
      {canManage && (
        <div className="flex justify-end">
          <Button type="submit" variant="primary" disabled={pending || !name.trim() || name.trim() === initial}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      )}
    </form>
  );
}

function MemberRow({ m, me, canManage }: { m: Member; me: boolean; canManage: boolean }) {
  const { run, pending, note } = useSave();
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <PersonAvatar name={m.name} email={m.email} src={m.avatar} className="size-9" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm">
          {m.name || <span className="text-fg-muted">No name yet</span>}
          {me && <span className="ml-2 text-[12px] text-fg-faint">(you)</span>}
        </p>
        <p className="truncate text-[12px] text-fg-muted">{m.email}</p>
        <AccessLine m={m} />
        {note}
      </div>
      {!m.joined && <Badge tone="neutral">Invited</Badge>}
      <AccessEditor m={m} />
      {m.omni ? null : canManage && !me ? (
        <>
          <select aria-label={`Role for ${m.email}`} className={selectClass} value={m.role} disabled={pending} onChange={(e) => run(() => setMemberRole(m.id, e.target.value))}>
            <option value="member">Member</option>
            <option value="owner">Owner</option>
          </select>
          <Button
            variant="danger"
            disabled={pending}
            aria-label={`Remove ${m.email}`}
            onClick={async () => {
              if (await ask({ title: `Remove ${m.name || m.email} from this CRM?`, body: "They won't be able to sign in to it anymore.", confirm: "Remove", danger: true })) run(() => removeMember(m.id));
            }}
          >
            <Trash2 />
          </Button>
        </>
      ) : (
        <span className="text-[12px] text-fg-faint">{m.role === "owner" ? "Owner" : "Member"}</span>
      )}
    </li>
  );
}

export function InviteForm() {
  const [f, setF] = useState({ email: "", name: "", role: "member" });
  const { run, pending, note } = useSave();
  return (
    <form
      className="space-y-2 rounded-xl border border-white/10 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => inviteMember(f), () => setF({ email: "", name: "", role: "member" }));
      }}
    >
      <p className="text-sm font-medium">Add someone</p>
      <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr_auto]">
        <div>
          <Label htmlFor="inv-email">Email</Label>
          <input id="inv-email" type="email" required className={inputClass} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="teammate@youragency.com" />
        </div>
        <div>
          <Label htmlFor="inv-name">Name (optional)</Label>
          <input id="inv-name" className={inputClass} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Sam Rivera" />
        </div>
        <div>
          <Label htmlFor="inv-role">Role</Label>
          <select id="inv-role" className={selectClass} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
            <option value="member">Member</option>
            <option value="owner">Owner</option>
          </select>
        </div>
      </div>
      <p className="text-[12px] text-fg-faint">They get an email with a sign-in link. Owners can also add people and rename the agency.</p>
      {note}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={pending}>
          <UserPlus /> {pending ? "Adding…" : "Add to team"}
        </Button>
      </div>
    </form>
  );
}
