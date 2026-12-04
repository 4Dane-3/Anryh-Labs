"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DateTime } from "luxon";
import { setCallback } from "@/app/admin/crm/actions";
import { clientLabel } from "@/lib/crm/types";
import { Button, inputClass, Label } from "@/components/dashboard/ui";
import { Modal } from "@/components/admin/crm/shared";

type Who = { id: string; name: string | null; company: string | null; callback_at?: string | null };

/** Pick when to call a client back: it goes on the calendar, with a Slack ping now and an hour before. */
export function CallbackForm({ client, timezone, onClose, onSaved }: { client: Who | null; timezone: string; onClose: () => void; onSaved?: (at: string) => void }) {
  return (
    <Modal open={!!client} onClose={onClose} title={client ? `Call back ${clientLabel(client)}` : "Callback"}>
      {client && <Form client={client} timezone={timezone} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  );
}

const local = (d: DateTime) => d.toFormat("yyyy-MM-dd'T'HH:mm");

function Form({ client, timezone, onClose, onSaved }: { client: Who; timezone: string; onClose: () => void; onSaved?: (at: string) => void }) {
  const router = useRouter();
  const [now] = useState(() => DateTime.now().setZone(timezone));
  const tomorrow10 = now.plus({ days: 1 }).set({ hour: 10, minute: 0, second: 0, millisecond: 0 });
  const [when, setWhen] = useState(() => (client.callback_at && Date.parse(client.callback_at) > Date.now() ? local(DateTime.fromISO(client.callback_at).setZone(timezone)) : local(tomorrow10)));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const roundUp = (d: DateTime) => d.set({ minute: Math.ceil(d.minute / 15) * 15, second: 0, millisecond: 0 });
  const quick: [string, DateTime][] = [
    ["In 1 hour", roundUp(now.plus({ hours: 1 }))],
    ["Tomorrow 10am", tomorrow10],
    ["Tomorrow 2pm", tomorrow10.set({ hour: 14 })],
    ["In 2 days", tomorrow10.plus({ days: 1 })],
    ["Next week", tomorrow10.plus({ days: 6 })],
  ];

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await setCallback(client.id, when, note);
          if (!r.ok) return setError(r.error);
          // Refresh before closing: closing unmounts this form, and a refresh started after that can be dropped
          router.refresh();
          onSaved?.(r.at);
          onClose();
        });
      }}
    >
      <div className="flex flex-wrap gap-1.5">
        {quick.map(([label, d]) => (
          <button
            key={label}
            type="button"
            onClick={() => setWhen(local(d))}
            className={`rounded-full border px-3 py-1 text-[12px] ${when === local(d) ? "border-brand/50 bg-brand/10 text-fg" : "border-line text-fg-muted hover:border-line-strong hover:text-fg"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div>
        <Label htmlFor="cb-when">Date and time ({timezone.replace(/_/g, " ")})</Label>
        <input id="cb-when" type="datetime-local" required className={inputClass} value={when} min={local(now)} onChange={(e) => setWhen(e.target.value)} />
      </div>
      <div>
        <Label htmlFor="cb-note">Note (optional)</Label>
        <input id="cb-note" className={inputClass} placeholder="Asked to call after 2pm, ask for the practice manager" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <p className="text-[12px] text-fg-faint">It goes on the calendar, and Migz pings your team in Slack now and an hour before (add your Slack ID in CRM Settings).</p>
      {error && <p className="text-[13px] text-bad">{error}</p>}
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={pending || !when}>
          {pending ? "Saving…" : "Set callback"}
        </Button>
      </div>
    </form>
  );
}
