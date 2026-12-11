"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Building2, Plus } from "lucide-react";
import { createAgency, openAgency } from "@/app/admin/agencies/actions";
import { Badge, Button, EmptyState, inputClass, Label, Panel } from "@/components/dashboard/ui";
import { Modal } from "@/components/admin/crm/shared";

export type AgencyRow = {
  id: string;
  name: string;
  /** The owner hasn't finished /crm/setup yet */
  settingUp?: boolean;
  isHome: boolean;
  createdAt: string;
  clients: number;
  members: { email: string; name: string | null; role: string; joined: boolean }[];
};

export function AgenciesView({ agencies }: { agencies: AgencyRow[] }) {
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [opening, startOpen] = useTransition();
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] text-fg-muted">{agencies.length === 1 ? "Just yours so far." : `${agencies.length} agencies.`}</p>
        <Button variant="primary" onClick={() => setAdding(true)}>
          <Plus /> Add agency
        </Button>
      </div>
      {message && <p className="rounded-lg border border-good/30 bg-good/10 px-3 py-2 text-[13px]">{message}</p>}
      {agencies.length ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {agencies.map((a) => (
            <Panel key={a.id} className="space-y-3 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="flex items-center gap-2 truncate text-base font-semibold">
                    <Building2 className="size-4 shrink-0 text-brand" /> {a.name}
                  </h2>
                  <p className="mt-0.5 text-[12px] text-fg-faint">
                    {a.clients.toLocaleString()} {a.clients === 1 ? "client" : "clients"} · added {new Date(a.createdAt).toLocaleDateString()}
                  </p>
                </div>
                {a.isHome ? <Badge tone="accent">Yours</Badge> : a.settingUp ? <Badge tone="neutral">Setting up</Badge> : null}
              </div>
              <ul className="space-y-1 text-[13px]">
                {a.members.map((m) => (
                  <li key={m.email} className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      {m.name ? `${m.name} · ` : ""}
                      <span className="text-fg-muted">{m.email}</span>
                    </span>
                    <span className="shrink-0 text-[11px] text-fg-faint">
                      {m.role === "owner" ? "Owner" : "Member"}
                      {m.joined ? "" : " · invited"}
                    </span>
                  </li>
                ))}
                {!a.members.length && <li className="text-fg-faint">No one yet.</li>}
              </ul>
              {!a.isHome && (
                <Button variant="ghost" disabled={opening} onClick={() => startOpen(() => openAgency(a.id))}>
                  Open their CRM
                </Button>
              )}
            </Panel>
          ))}
        </div>
      ) : (
        <Panel>
          <EmptyState title="No agencies yet">Run the agencies migration, then reload.</EmptyState>
        </Panel>
      )}
      <Modal open={adding} onClose={() => setAdding(false)} title="Add an agency">
        {adding && (
          <AddForm
            onDone={(m) => {
              setAdding(false);
              setMessage(m);
            }}
          />
        )}
      </Modal>
    </div>
  );
}

function AddForm({ onDone }: { onDone: (message: string) => void }) {
  const router = useRouter();
  const [f, setF] = useState({ name: "", ownerEmail: "", ownerName: "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await createAgency(f);
          if (!r.ok) return setError(r.error);
          router.refresh();
          onDone(r.message);
        });
      }}
    >
      <div>
        <Label htmlFor="ag-name">Agency name (optional)</Label>
        <input id="ag-name" className={inputClass} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Northside Marketing" />
        <p className="mt-1 text-[12px] text-fg-faint">Their emails and booking page go out under this name. Leave it blank and the owner names it during setup.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="ag-owner">Owner&apos;s email</Label>
          <input id="ag-owner" type="email" required className={inputClass} value={f.ownerEmail} onChange={(e) => setF({ ...f, ownerEmail: e.target.value })} placeholder="owner@theiragency.com" />
        </div>
        <div>
          <Label htmlFor="ag-owner-name">Owner&apos;s name (optional)</Label>
          <input id="ag-owner-name" className={inputClass} value={f.ownerName} onChange={(e) => setF({ ...f, ownerName: e.target.value })} placeholder="Jordan Lee" />
        </div>
      </div>
      <p className="text-[12px] text-fg-faint">They get an email with a sign-in link. Their first stop is a step-by-step setup (agency name, their name, Twilio calling and transcription keys) that they have to finish before the CRM opens.</p>
      {error && <p className="text-[13px] text-bad">{error}</p>}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Adding…" : "Add agency"}
        </Button>
      </div>
    </form>
  );
}
