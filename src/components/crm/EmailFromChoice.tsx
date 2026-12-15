"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveEmailFrom } from "@/app/crm/settings/actions";
import { EMAIL_KINDS, EMAIL_KIND_LABEL, domainOf, type FromMode, type FromModes } from "@/lib/crm/email-from";
import { Button, inputClass, Label } from "@/components/dashboard/ui";
import { cn } from "@/lib/utils";

/**
 * Settings → Email: which address each kind of CRM email comes from. Professional is a person's address, so
 * replies come back; no-reply is an address on the same domain that nobody reads. The agency's hidden copy of
 * every email goes to its own inbox either way.
 */
export function EmailFromChoice({ professional, replyTo, noreply, modes, canManage, ready }: { professional: string; replyTo: string | null; noreply: string | null; modes: FromModes; canManage: boolean; ready: boolean }) {
  const router = useRouter();
  const [address, setAddress] = useState(noreply ?? "");
  const [choice, setChoice] = useState<FromModes>(modes);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const suggestion = `noreply@${domainOf(professional)}`;
  const inbox = replyTo || professional;
  const changed = address.trim().toLowerCase() !== (noreply ?? "") || EMAIL_KINDS.some((k) => choice[k] !== modes[k]);

  if (!ready) return <p className="text-[13px] text-fg-muted">Ask Anryh Labs to run migration 20270107000000_crm_email_from.sql to choose a no-reply address.</p>;

  const pick = (kind: (typeof EMAIL_KINDS)[number], mode: FromMode) => setChoice((c) => ({ ...c, [kind]: mode }));

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[14px] font-medium">Which address sends what</p>
        <p className="mt-1 text-[13px] leading-relaxed text-fg-muted">
          <b className="text-fg">Professional</b> ({professional}): replies come back to {inbox}. <b className="text-fg">No-reply</b>: replies go nowhere, good for reminders. Either way, a hidden copy of every email goes to {inbox}.
        </p>
      </div>

      <div className="max-w-sm">
        <Label htmlFor="noreply">No-reply address</Label>
        <input id="noreply" type="email" disabled={!canManage} className={inputClass} value={address} onChange={(e) => setAddress(e.target.value)} placeholder={suggestion} />
        <p className="mt-1 text-[12px] text-fg-faint">On {domainOf(professional)}, the domain you already verified. No inbox needed.</p>
      </div>

      <ul className="divide-y divide-white/10 rounded-xl border border-white/10">
        {EMAIL_KINDS.map((kind) => (
          <li key={kind} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
            <span className="text-[13px]">{EMAIL_KIND_LABEL[kind]}</span>
            <div role="radiogroup" aria-label={`${EMAIL_KIND_LABEL[kind]} come from`} className="flex rounded-lg border border-white/10 p-0.5 text-[12px]">
              {(["professional", "noreply"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={choice[kind] === mode}
                  disabled={!canManage}
                  onClick={() => pick(kind, mode)}
                  className={cn("rounded-md px-2.5 py-1 transition-colors disabled:cursor-not-allowed", choice[kind] === mode ? "bg-white/10 text-fg" : "text-fg-muted hover:text-fg")}
                >
                  {mode === "professional" ? "Professional" : "No-reply"}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>

      {msg && <p className={msg.ok ? "text-[13px] text-good" : "text-[13px] text-bad"}>{msg.text}</p>}
      {canManage && (
        <div className="flex justify-end">
          <Button
            variant="primary"
            disabled={pending || !changed}
            onClick={() =>
              start(async () => {
                setMsg(null);
                const r = await saveEmailFrom({ noreply: address, modes: choice });
                setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
                if (r.ok) router.refresh();
              })
            }
          >
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      )}
    </div>
  );
}
