"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { KeyRound } from "lucide-react";
import { setMemberAccess, setOwnerAccessControl } from "@/app/crm/settings/access-actions";
import { ACTIONS, OMNI_TITLE, TABS, type Access, type Perm } from "@/lib/crm/access";
import type { MemberAccessView } from "@/lib/crm/access-view";
import { Badge, Button } from "@/components/dashboard/ui";
import { cn } from "@/lib/utils";

const LABEL: Record<Perm, string> = Object.fromEntries([...TABS, ...ACTIONS].map((p) => [p.perm, p.label])) as Record<Perm, string>;

/** "No Content · can't delete clients": what's switched off, in one line. Null when everything is on. */
export function accessSummary(a: Access) {
  const tabs = TABS.filter((t) => !a[t.perm]).map((t) => t.label);
  const acts = ACTIONS.filter((x) => !a[x.perm]).map((x) => x.label.toLowerCase());
  const parts = [...(tabs.length ? [`No ${tabs.join(", ")}`] : []), ...(acts.length ? [`can't ${acts.join(", ")}`] : [])];
  return parts.length ? parts.join(" · ") : null;
}

/** The badge in a person's row: Omni-Lord, or their access when some of it is off. */
export function AccessLine({ m }: { m: MemberAccessView }) {
  if (m.omni) return <Badge tone="accent">{OMNI_TITLE}</Badge>;
  const off = accessSummary(m.access);
  return off ? <p className="truncate text-[12px] text-fg-faint">{off}</p> : null;
}

/** The Access button and its panel: tabs and actions to switch, and (for the Omni-Lord) an owner's right to set access. */
export function AccessEditor({ m }: { m: MemberAccessView }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Access>(m.access);
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  if (m.omni || (!m.canEdit && !m.canGrant)) return null;

  const run = (fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>) =>
    start(async () => {
      const r = await fn();
      setNote(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  const changed = (Object.keys(draft) as Perm[]).some((p) => draft[p] !== m.access[p]);

  const box = (perm: Perm) => (
    <label key={perm} className={cn("flex items-center gap-2 text-[13px]", !m.canEdit && "opacity-60")}>
      <input type="checkbox" className="size-4 accent-brand" disabled={!m.canEdit || pending} checked={draft[perm]} onChange={(e) => setDraft({ ...draft, [perm]: e.target.checked })} />
      {LABEL[perm]}
    </label>
  );

  return (
    <>
      <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)} title={`Access for ${m.email}`}>
        <KeyRound /> Access
      </Button>
      {open && (
        <div className="basis-full space-y-4 rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <fieldset className="space-y-2">
              <legend className="mb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-brand/80">Tabs they open</legend>
              {TABS.map((t) => box(t.perm))}
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="mb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-brand/80">What they can do</legend>
              {ACTIONS.map((a) => box(a.perm))}
            </fieldset>
          </div>
          {m.canGrant && (
            <label className="flex items-center gap-2 border-t border-white/10 pt-3 text-[13px]">
              <input type="checkbox" className="size-4 accent-brand" disabled={pending} checked={m.setsAccess} onChange={(e) => run(() => setOwnerAccessControl(m.id, e.target.checked))} />
              Can set their team&apos;s access
            </label>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {m.canEdit && (
              <Button size="sm" variant="primary" disabled={!changed || pending} onClick={() => run(() => setMemberAccess(m.id, draft))}>
                {pending ? "Saving…" : "Save access"}
              </Button>
            )}
            {note && <span className={cn("text-[12px]", note.ok ? "text-fg-muted" : "text-bad")}>{note.text}</span>}
          </div>
        </div>
      )}
    </>
  );
}
