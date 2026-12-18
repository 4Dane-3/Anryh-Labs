"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { placeCrmDemoCall } from "@/app/admin/crm/voice-actions";
import { clientFirstName, type CrmClient } from "@/lib/crm/types";
import { Button, inputClass, Label } from "@/components/dashboard/ui";
import { Modal } from "@/components/admin/crm/shared";

export type DemoVoice = { home: boolean; connected: boolean; phoneNumber: string | null };

/** The agency's own ElevenLabs agent calls the number typed in, right now: a live demo during the sales call. */
export function DemoCallDialog({ open, onClose, client, voice }: { open: boolean; onClose: () => void; client?: CrmClient; voice: DemoVoice }) {
  return (
    <Modal open={open} onClose={onClose} title="Demo call">
      {voice.connected ? (
        <Form client={client} voice={voice} onClose={onClose} />
      ) : (
        <div className="space-y-3 text-sm text-fg-muted">
          {voice.home ? (
            <p>Emma&apos;s clinic agent isn&apos;t set up on this server yet (ELEVENLABS_CLINIC_AGENT_ID and the voice keys). Once it is, she can call a prospect while you&apos;re on the phone with them.</p>
          ) : (
            <p>Connect your ElevenLabs agent first. Then your agent can call a prospect while you&apos;re on the phone with them, so they hear it for themselves.</p>
          )}
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>Close</Button>
            {!voice.home && (
              <Link href="/crm/settings" className="inline-flex h-9 items-center rounded-lg bg-brand px-4 text-sm font-medium text-brand-fg">
                Open CRM Settings
              </Link>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function Form({ client, voice, onClose }: { client?: CrmClient; voice: DemoVoice; onClose: () => void }) {
  const [f, setF] = useState({ phone: client?.phone ?? "", firstName: (client && clientFirstName(client)) || "", company: client?.company ?? "", city: "", interest: "", consent: false });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: k === "consent" ? e.target.checked : e.target.value });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setMsg(null);
          const r = await placeCrmDemoCall({ clientId: client?.id ?? null, ...f });
          setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
        });
      }}
    >
      <p className="text-[13px] text-fg-muted">
        {voice.home ? "Emma calls this number right now as the clinic you name below, qualifies them and offers a consultation" : `Your agent calls this number right now${voice.phoneNumber ? ` from ${voice.phoneNumber}` : ""}`}. Usually their cell, while you&apos;re on the call together.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="demo-phone">Number to call</Label>
          <input id="demo-phone" type="tel" required className={inputClass} value={f.phone} onChange={set("phone")} placeholder="(555) 123-4567" />
        </div>
        <div>
          <Label htmlFor="demo-first">Their first name</Label>
          <input id="demo-first" required className={inputClass} value={f.firstName} onChange={set("firstName")} />
        </div>
        <div>
          <Label htmlFor="demo-company">{voice.home ? "Clinic Emma speaks for" : "Company the agent speaks for"}</Label>
          <input id="demo-company" required className={inputClass} value={f.company} onChange={set("company")} placeholder={voice.home ? "Their clinic's name" : "Their business name"} />
        </div>
        <div>
          <Label htmlFor="demo-city">City (optional)</Label>
          <input id="demo-city" className={inputClass} value={f.city} onChange={set("city")} />
        </div>
      </div>
      <div>
        <Label htmlFor="demo-interest">What the &ldquo;lead&rdquo; asked about (optional)</Label>
        <input id="demo-interest" className={inputClass} value={f.interest} onChange={set("interest")} placeholder={voice.home ? "e.g. a hair transplant consultation" : "e.g. a free consultation"} />
      </div>
      <label className="flex items-start gap-2 text-[13px]">
        <input type="checkbox" className="mt-0.5" checked={f.consent} onChange={set("consent")} />
        <span>They said yes to getting this call.</span>
      </label>
      {msg && <p className={msg.ok ? "text-[13px] text-good" : "text-[13px] text-bad"}>{msg.text}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onClose}>
          {msg?.ok ? "Done" : "Cancel"}
        </Button>
        <Button type="submit" variant="primary" disabled={pending || !f.consent}>
          {pending ? "Calling…" : "Call now"}
        </Button>
      </div>
    </form>
  );
}
