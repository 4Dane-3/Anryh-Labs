"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2, UserPlus } from "lucide-react";
import { inviteMember, removeMember, saveAgencyName, saveMyName, setMemberRole } from "@/app/crm/settings/actions";
import { Badge, Button, inputClass, Label, Panel, PanelHeader } from "@/components/dashboard/ui";
import { selectClass } from "@/components/admin/crm/shared";

type Member = { id: string; email: string; name: string | null; role: string; joined: boolean };

export function CrmSettingsView({ me, agency, canManage, visiting, members }: { me: { id: string; email: string; name: string | null }; agency: { name: string; fromName: string }; canManage: boolean; visiting: boolean; members: Member[] }) {
  return (
    <div className="space-y-6">
      <Panel>
        <PanelHeader title="You" description={visiting ? "Your own name, from your agency. It signs what you send while you're helping here." : "Your name signs the emails you send: the info email and your follow-ups."} />
        <div className="p-5">
          <NameForm initial={me.name ?? ""} email={me.email} />
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Agency" description="Emails, invites and the booking page go out under this name." />
        <div className="p-5">
          <AgencyForm initial={agency.name} canManage={canManage} />
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Team" description="Everyone who can sign in to this CRM. They all see the same clients and calendar." />
        <div className="space-y-4 p-5">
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

function NameForm({ initial, email }: { initial: string; email: string }) {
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
          <input id="me-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Dane Martinez" />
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

function AgencyForm({ initial, canManage }: { initial: string; canManage: boolean }) {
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
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm">
          {m.name || <span className="text-fg-muted">No name yet</span>}
          {me && <span className="ml-2 text-[12px] text-fg-faint">(you)</span>}
        </p>
        <p className="truncate text-[12px] text-fg-muted">{m.email}</p>
        {note}
      </div>
      {!m.joined && <Badge tone="neutral">Invited</Badge>}
      {canManage && !me ? (
        <>
          <select aria-label={`Role for ${m.email}`} className={selectClass} value={m.role} disabled={pending} onChange={(e) => run(() => setMemberRole(m.id, e.target.value))}>
            <option value="member">Member</option>
            <option value="owner">Owner</option>
          </select>
          <Button
            variant="danger"
            disabled={pending}
            aria-label={`Remove ${m.email}`}
            onClick={() => {
              if (confirm(`Remove ${m.name || m.email} from this CRM? They won't be able to sign in to it anymore.`)) run(() => removeMember(m.id));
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

function InviteForm() {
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
