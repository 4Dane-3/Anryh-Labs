"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveClient } from "@/app/admin/crm/actions";
import { CallbackForm } from "@/components/admin/crm/CallbackForm";
import { AVAILABILITIES, AVAILABILITY_LABEL, CLIENT_STATUSES, clientLabel, INDUSTRIES, STATUS_LABEL, type CrmClient } from "@/lib/crm/types";
import { Button, inputClass, Label } from "@/components/dashboard/ui";
import { Modal } from "@/components/admin/crm/shared";
import { cn } from "@/lib/utils";

export function ClientForm({ open, onClose, client, timezone }: { open: boolean; onClose: () => void; client?: CrmClient | null; timezone: string }) {
  // Saving with status Callback asks for the time next
  const [callbackFor, setCallbackFor] = useState<{ id: string; name: string | null; company: string | null; callback_at?: string | null } | null>(null);
  return (
    <>
      <Modal open={open} onClose={onClose} title={client ? `Edit ${clientLabel(client)}` : "Add a client"}>
        {open && <Form client={client ?? null} onClose={onClose} onCallback={setCallbackFor} />}
      </Modal>
      <CallbackForm client={callbackFor} timezone={timezone} onClose={() => setCallbackFor(null)} />
    </>
  );
}

function Form({ client, onClose, onCallback }: { client: CrmClient | null; onClose: () => void; onCallback: (c: { id: string; name: string | null; company: string | null; callback_at?: string | null }) => void }) {
  const router = useRouter();
  const [f, setF] = useState({ name: client?.name ?? "", email: client?.email ?? "", phone: client?.phone ?? "", company: client?.company ?? "", industry: client?.industry ?? "", reference: client?.reference ?? "", availability: (client?.availability ?? "") as string, status: client?.status ?? "lead" });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          // A callback keeps the client's current status until its time is saved
          const wantsCallback = f.status === "callback" && !(client?.status === "callback" && client.callback_at);
          const r = await saveClient({ id: client?.id, ...f, status: wantsCallback ? (client?.status ?? "lead") : f.status });
          if (!r.ok) return setError(r.error);
          onClose();
          if (wantsCallback) onCallback({ id: r.id, name: f.name || null, company: f.company || null, callback_at: client?.callback_at });
          else if (!client) router.push(`/crm/clients/${r.id}`);
          else router.refresh();
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="c-company">Company</Label>
          <input id="c-company" autoFocus className={inputClass} value={f.company} onChange={set("company")} />
        </div>
        <div>
          <Label htmlFor="c-name">Contact (who you speak to)</Label>
          <input id="c-name" className={inputClass} value={f.name} onChange={set("name")} />
        </div>
        <div>
          <Label htmlFor="c-email">Email</Label>
          <input id="c-email" type="email" className={inputClass} value={f.email} onChange={set("email")} />
        </div>
        <div>
          <Label htmlFor="c-phone">Phone</Label>
          <input id="c-phone" type="tel" className={inputClass} value={f.phone} onChange={set("phone")} />
        </div>
        <div>
          <Label htmlFor="c-industry">Industry</Label>
          <input id="c-industry" list="c-industries" className={inputClass} placeholder="Roofing, Hair transplant clinic…" value={f.industry} onChange={set("industry")} />
          <datalist id="c-industries">
            {INDUSTRIES.map((i) => (
              <option key={i} value={i} />
            ))}
          </datalist>
        </div>
        <div>
          <Label htmlFor="c-status">Status</Label>
          <select id="c-status" className={cn(inputClass, "[&>option]:bg-[#26282a]")} value={f.status} onChange={set("status")}>
            {CLIENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="c-availability">Availability (when to cold call)</Label>
          <select id="c-availability" className={cn(inputClass, "[&>option]:bg-[#26282a]")} value={f.availability} onChange={set("availability")}>
            <option value="">Not set</option>
            {AVAILABILITIES.map((a) => (
              <option key={a} value={a}>
                {AVAILABILITY_LABEL[a]}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="c-reference">Referred by (optional)</Label>
          <input id="c-reference" className={inputClass} placeholder="Sarah at the front desk" value={f.reference} onChange={set("reference")} />
          <p className="mt-1 text-[12px] text-fg-faint">Who sent you to this contact. The referral info email opens with &ldquo;{f.reference.trim() || "Sarah at the front desk"} suggested I reach out&rdquo;.</p>
        </div>
      </div>
      {error && <p className="text-[13px] text-bad">{error}</p>}
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Saving…" : client ? "Save" : "Add client"}
        </Button>
      </div>
    </form>
  );
}
