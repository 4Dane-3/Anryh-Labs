"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { DateTime } from "luxon";
import { ChevronLeft, ChevronRight, Download, RotateCcw, FileUp, Mail, Pencil, Plus, Search, Send, Trash2, UserPlus } from "lucide-react";
import { deleteClients, moveColumn, undoDelete, setAvailability, setClientField } from "@/app/admin/crm/actions";
import { ask } from "@/components/crm/Dialogs";
import { AVAILABILITIES, AVAILABILITY_LABEL, availableOn, CLIENT_STATUSES, clientLabel, STATUS_LABEL, type ClientStatus, type CrmClient, type CrmColumn, type CrmSettings } from "@/lib/crm/types";
import { Button, EmptyState, inputClass, Panel } from "@/components/dashboard/ui";
import { CustomCell } from "@/components/admin/crm/CustomCell";
import { ColumnEditor } from "@/components/admin/crm/ColumnEditor";
import { CsvImport } from "@/components/admin/crm/CsvImport";
import { AvailabilitySelect } from "@/components/admin/crm/AvailabilitySelect";
import { ClientForm } from "@/components/admin/crm/ClientForm";
import { CallbackForm } from "@/components/admin/crm/CallbackForm";
import { InfoEmailSettingsForm, type InfoEmailCopy } from "@/components/admin/crm/InfoEmail";
import { MeetingBadge, selectClass, STATUS_TONE } from "@/components/admin/crm/shared";
import { BulkFollowUp, FollowUpCopyForm, type FollowUpCopyView } from "@/components/admin/crm/FollowUps";
import { CADENCES } from "@/lib/crm/followups";
import { cn } from "@/lib/utils";

const TONE_TEXT = { neutral: "text-fg-muted", accent: "text-brand", good: "text-good", bad: "text-bad" } as const;
const PAGE = 200;

type AddedFilter = { kind: "all" } | { kind: "preset"; id: "today" | "7d" | "30d" | "month" } | { kind: "day"; day: string } | { kind: "range"; from: string; to: string };
const ADDED_PRESETS = [
  { id: "today", label: "Added today" },
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "month", label: "This month" },
] as const;
/** The availability filter asks "who can I call then", so Saturday also finds "Weekends" and "Any day". */
const CALL_WHEN = [
  { id: "weekdays", label: "Weekdays", days: [1, 2, 3, 4, 5] },
  { id: "weekend", label: "Weekend (Sat or Sun)", days: [6, 7] },
  { id: "saturday", label: "Saturday", days: [6] },
  { id: "sunday", label: "Sunday", days: [7] },
] as const;
type CallWhen = "all" | "today" | "none" | (typeof CALL_WHEN)[number]["id"];

/** Today's ISO weekday (1 = Monday) in the staff timezone. */
const weekdayIn = (zone: string, now: number): number => DateTime.fromMillis(now).setZone(zone).weekday;
const WEEKDAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const localDay = (iso: string) => DateTime.fromISO(iso).toISODate()!;

/** Whether a client added at `iso` passes the date filter (local time, whole days). */
function addedMatches(f: AddedFilter, iso: string, now: number) {
  if (f.kind === "all") return true;
  const day = localDay(iso);
  if (f.kind === "day") return day === f.day;
  if (f.kind === "range") return (!f.from || day >= f.from) && (!f.to || day <= f.to);
  const today = DateTime.fromMillis(now).startOf("day");
  const from = f.id === "today" ? today : f.id === "7d" ? today.minus({ days: 6 }) : f.id === "30d" ? today.minus({ days: 29 }) : today.startOf("month");
  return day >= from.toISODate()!;
}

function csvEscape(v: unknown) {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** What this person may do here (lib/crm/access.ts); the actions check it again */
export type ClientsCan = { delete: boolean; importExport: boolean; emails: boolean };

export function ClientsView({ clients, columns, settings, followUpCopy, infoCopy, can = { delete: true, importExport: true, emails: true } }: { clients: CrmClient[]; columns: CrmColumn[]; settings: CrmSettings; followUpCopy: FollowUpCopyView; infoCopy: InfoEmailCopy; can?: ClientsCan }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [now] = useState(() => Date.now());
  // ?status=lead opens the list on one stage (the dashboard's pipeline links here)
  const linkedStatus = useSearchParams().get("status");
  const [status, setStatus] = useState<ClientStatus | "all">(() => ((CLIENT_STATUSES as readonly string[]).includes(linkedStatus ?? "") ? (linkedStatus as ClientStatus) : "all"));
  const [filterCol, setFilterCol] = useState<{ id: string; value: string } | null>(null);
  const [industry, setIndustry] = useState<string>("all");
  const [callWhen, setCallWhen] = useState<CallWhen>("all");
  const todayIso = weekdayIn(settings.timezone, now);
  const [added, setAdded] = useState<AddedFilter>({ kind: "all" });
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState<null | "add" | "import" | "column" | "followup" | "copy" | "info">(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const params = useSearchParams();
  // The last delete, with its Undo button. A delete from a client's page lands here with ?undo=
  const [undo, setUndo] = useState<{ trashId: string; n: number } | null>(() => {
    const id = params.get("undo");
    return id ? { trashId: id, n: Number(params.get("n")) || 1 } : null;
  });
  const [editCol, setEditCol] = useState<CrmColumn | null>(null);
  const [pending, start] = useTransition();
  const [statusOverride, setStatusOverride] = useState<Record<string, ClientStatus>>({});
  const [callbackFor, setCallbackFor] = useState<CrmClient | null>(null);

  const selectCols = columns.filter((c) => c.type === "select" || c.type === "checkbox");
  const counts = useMemo(() => {
    const m: Record<string, number> = { all: clients.length };
    for (const c of clients) m[statusOverride[c.id] ?? c.status] = (m[statusOverride[c.id] ?? c.status] ?? 0) + 1;
    return m;
  }, [clients, statusOverride]);

  const industries = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of clients) if (c.industry) m.set(c.industry, (m.get(c.industry) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [clients]);

  // How many clients each availability choice finds
  const callCounts = useMemo(() => {
    const on = (days: readonly number[]) => clients.filter((c) => availableOn(c.availability, days)).length;
    return { today: on([todayIso]), none: clients.filter((c) => !c.availability).length, ...Object.fromEntries(CALL_WHEN.map((w) => [w.id, on(w.days)])) } as Record<Exclude<CallWhen, "all">, number>;
  }, [clients, todayIso]);

  // The latest days clients were added, with counts: one pick finds a CSV import
  const recentDays = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of clients) {
      const d = localDay(c.created_at);
      m.set(d, (m.get(d) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 7);
  }, [clients]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const digits = needle.replace(/\D/g, "");
    return clients.filter((c) => {
      if (status !== "all" && (statusOverride[c.id] ?? c.status) !== status) return false;
      if (industry !== "all" && (industry === "__none" ? !!c.industry : c.industry !== industry)) return false;
      if (callWhen === "none" ? !!c.availability : callWhen !== "all" && !availableOn(c.availability, callWhen === "today" ? [todayIso] : CALL_WHEN.find((w) => w.id === callWhen)!.days)) return false;
      if (!addedMatches(added, c.created_at, now)) return false;
      if (filterCol) {
        const v = c.custom[filterCol.id];
        if (filterCol.value === "__empty" ? v != null && v !== "" : String(v ?? "") !== filterCol.value) return false;
      }
      if (!needle) return true;
      return (
        c.name?.toLowerCase().includes(needle) ||
        c.email?.includes(needle) ||
        c.company?.toLowerCase().includes(needle) ||
        c.industry?.toLowerCase().includes(needle) ||
        (digits.length >= 3 && c.phone?.replace(/\D/g, "").includes(digits)) ||
        Object.values(c.custom).some((v) => typeof v === "string" && v.toLowerCase().includes(needle))
      );
    });
  }, [clients, q, status, industry, filterCol, statusOverride, added, now, callWhen, todayIso]);

  const exportCsv = () => {
    const head = ["Contact", "Email", "Phone", "Company", "Industry", "Availability", "Status", ...columns.map((c) => c.label), "Added"];
    const lines = shown.map((c) => [c.name, c.email, c.phone, c.company, c.industry, c.availability ? AVAILABILITY_LABEL[c.availability] : null, STATUS_LABEL[c.status], ...columns.map((col) => c.custom[col.id]), c.created_at.slice(0, 10)].map(csvEscape).join(","));
    const blob = new Blob([[head.map(csvEscape).join(","), ...lines].join("\r\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `clients-${DateTime.now().toISODate()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const allShownSelected = shown.length > 0 && shown.slice(0, limit).every((c) => selected.has(c.id));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-faint" />
            <input aria-label="Search clients" className={cn(inputClass, "h-8 py-0 pl-9 text-[13px]")} placeholder="Search name, email, phone, company" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {industries.length > 0 && (
            <select
              aria-label="Filter by industry"
              className={cn(inputClass, "h-8 w-auto py-0 text-[13px] [&>option]:bg-[#26282a]", industry === "all" && "text-fg-faint")}
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
            >
              <option value="all">All industries</option>
              {industries.map(([name, n]) => (
                <option key={name} value={name}>
                  {name} ({n})
                </option>
              ))}
              <option value="__none">No industry</option>
            </select>
          )}
          <select
            aria-label="Filter by availability"
            className={cn(inputClass, "h-8 w-auto py-0 text-[13px] [&>option]:bg-[#26282a]", callWhen === "all" && "text-fg-faint")}
            value={callWhen}
            onChange={(e) => setCallWhen(e.target.value as CallWhen)}
          >
            <option value="all">Any availability</option>
            <option value="today">
              Can call today, {WEEKDAY[todayIso - 1]} ({callCounts.today})
            </option>
            {CALL_WHEN.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label} ({callCounts[w.id]})
              </option>
            ))}
            <option value="none">Not set ({callCounts.none})</option>
          </select>
          <select
            aria-label="Filter by date added"
            className={cn(inputClass, "h-8 w-auto py-0 text-[13px] [&>option]:bg-[#26282a] [&>optgroup]:bg-[#26282a]", added.kind === "all" && "text-fg-faint")}
            value={added.kind === "all" ? "all" : added.kind === "preset" ? `p:${added.id}` : added.kind === "day" ? `d:${added.day}` : "range"}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "all") setAdded({ kind: "all" });
              else if (v === "range") setAdded({ kind: "range", from: recentDays.at(-1)?.[0] ?? "", to: DateTime.fromMillis(now).toISODate()! });
              else if (v.startsWith("p:")) setAdded({ kind: "preset", id: v.slice(2) as (typeof ADDED_PRESETS)[number]["id"] });
              else setAdded({ kind: "day", day: v.slice(2) });
            }}
          >
            <option value="all">Any date added</option>
            {ADDED_PRESETS.map((p) => (
              <option key={p.id} value={`p:${p.id}`}>
                {p.label}
              </option>
            ))}
            {recentDays.length > 0 && (
              <optgroup label="Added on">
                {recentDays.map(([day, n]) => (
                  <option key={day} value={`d:${day}`}>
                    {DateTime.fromISO(day).toFormat("ccc, LLL d")} ({n})
                  </option>
                ))}
              </optgroup>
            )}
            <option value="range">Custom range…</option>
          </select>
          {added.kind === "range" && (
            <div className="flex items-center gap-1 text-[12px] text-fg-faint">
              <input
                type="date"
                aria-label="Added from"
                className={cn(inputClass, "h-8 w-auto py-0 text-[13px] [color-scheme:dark]")}
                value={added.from}
                max={added.to || undefined}
                onChange={(e) => setAdded({ ...added, from: e.target.value })}
              />
              to
              <input
                type="date"
                aria-label="Added to"
                className={cn(inputClass, "h-8 w-auto py-0 text-[13px] [color-scheme:dark]")}
                value={added.to}
                min={added.from || undefined}
                onChange={(e) => setAdded({ ...added, to: e.target.value })}
              />
            </div>
          )}
          {selectCols.length > 0 && (
            <select
              aria-label="Filter by column"
              className={cn(inputClass, "h-8 w-auto py-0 text-[13px] [&>option]:bg-[#26282a] [&>optgroup]:bg-[#26282a]", !filterCol && "text-fg-faint")}
              value={filterCol ? `${filterCol.id}::${filterCol.value}` : ""}
              onChange={(e) => {
                const [id, value] = e.target.value.split("::");
                setFilterCol(id ? { id, value } : null);
              }}
            >
              <option value="">All columns</option>
              {selectCols.map((c) => (
                <optgroup key={c.id} label={c.label}>
                  {(c.type === "checkbox" ? [{ value: "true", label: "Checked" }] : c.options.map((o) => ({ value: o.value, label: o.value }))).map((o) => (
                    <option key={o.value} value={`${c.id}::${o.value}`}>
                      {c.label}: {o.label}
                    </option>
                  ))}
                  <option value={`${c.id}::__empty`}>{c.label}: blank</option>
                </optgroup>
              ))}
            </select>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {can.emails && (
            <>
              <Button size="sm" variant="ghost" onClick={() => setModal("info")} title="Edit the info email">
                <Send /> Info email
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setModal("copy")} title="Edit the follow-up emails">
                <Mail /> Follow-ups
              </Button>
            </>
          )}
          {can.importExport && (
            <>
              <Button size="sm" variant="ghost" onClick={exportCsv} disabled={!shown.length} title="Download the clients shown as a CSV">
                <Download /> Export
              </Button>
              <span aria-hidden className="mx-1 h-5 w-px bg-line" />
              <Button size="sm" variant="secondary" onClick={() => setModal("import")}>
                <FileUp /> Import CSV
              </Button>
            </>
          )}
          <Button size="sm" variant="primary" onClick={() => setModal("add")}>
            <UserPlus /> Add client
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(["all", ...CLIENT_STATUSES] as const).map((s) => (
          <button
            key={s}
            onClick={() => setStatus(s)}
            className={cn(
              "rounded-full border px-3 py-1 text-[12px] transition-colors",
              status === s ? "border-brand/50 bg-brand/10 text-fg" : "border-line text-fg-muted hover:border-line-strong hover:text-fg",
            )}
          >
            {s === "all" ? "All" : STATUS_LABEL[s]} <span className="font-mono text-fg-faint">{counts[s] ?? 0}</span>
          </button>
        ))}
      </div>

      {selected.size > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-brand/30 bg-ink-raised px-4 py-2 text-[13px] shadow-lg shadow-black/20">
          <span className="font-medium text-fg">
            {selected.size.toLocaleString()} selected
          </span>
          {selected.size < shown.length ? (
            <button className="text-brand hover:underline" onClick={() => setSelected(new Set(shown.map((c) => c.id)))}>
              Select all {shown.length.toLocaleString()}
              {shown.length < clients.length ? " matching" : ""}
            </button>
          ) : (
            <span className="text-fg-muted">All {shown.length.toLocaleString()}{shown.length < clients.length ? " matching" : ""} selected</span>
          )}
          <button className="text-fg-muted hover:text-fg" onClick={() => setSelected(new Set())}>
            Clear
          </button>
          <span className="ml-auto flex flex-wrap items-center gap-1.5">
            <select
              aria-label="Set availability for the selected clients"
              className={cn(inputClass, "h-8 w-auto py-0 text-[13px] [&>option]:bg-[#26282a]")}
              value=""
              disabled={pending}
              onChange={(e) => {
                const v = e.target.value;
                start(async () => {
                  const r = await setAvailability([...selected], v === "clear" ? "" : v);
                  if (r.ok) setSelected(new Set());
                  setNotice(r.ok ? { ok: true, text: `Availability updated for ${r.updated.toLocaleString()} client${r.updated === 1 ? "" : "s"}.` } : { ok: false, text: r.error });
                  router.refresh();
                });
              }}
            >
              <option value="" disabled>
                Set availability…
              </option>
              {AVAILABILITIES.map((a) => (
                <option key={a} value={a}>
                  {AVAILABILITY_LABEL[a]}
                </option>
              ))}
              <option value="clear">Not set</option>
            </select>
            {can.emails && (
              <Button size="sm" variant="secondary" onClick={() => setModal("followup")}>
                <Mail /> Start follow-ups
              </Button>
            )}
            {can.delete && (
              <Button
                size="sm"
                variant="danger"
                disabled={pending}
                onClick={async () => {
                  const n = `${selected.size.toLocaleString()} client${selected.size === 1 ? "" : "s"}`;
                  if (!(await ask({ title: `Delete ${n}?`, body: "Their notes and meetings go too. You can undo it for 10 minutes.", confirm: `Delete ${n}`, danger: true }))) return;
                  start(async () => {
                    const r = await deleteClients([...selected]);
                    setSelected(new Set());
                    if (r.ok && r.trashId) setUndo({ trashId: r.trashId, n: r.deleted });
                    else if (!r.ok) setNotice({ ok: false, text: r.error });
                    router.refresh();
                  });
                }}
              >
                <Trash2 /> {pending ? "Deleting…" : "Delete"}
              </Button>
            )}
          </span>
        </div>
      )}

      {undo && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-ink-raised px-4 py-2 text-[13px] text-fg">
          <span>
            Deleted {undo.n.toLocaleString()} client{undo.n === 1 ? "" : "s"}.
          </span>
          <span className="flex items-center gap-3">
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await undoDelete(undo.trashId);
                  setUndo(null);
                  setNotice(r.ok ? { ok: true, text: `Restored ${r.restored.toLocaleString()} client${r.restored === 1 ? "" : "s"}.` } : { ok: false, text: r.error });
                  router.replace("/crm/clients");
                  router.refresh();
                })
              }
            >
              <RotateCcw /> {pending ? "Restoring…" : "Undo"}
            </Button>
            <button
              className="text-fg-muted hover:text-fg"
              onClick={() => {
                setUndo(null);
                if (params.get("undo")) router.replace("/crm/clients");
              }}
            >
              Dismiss
            </button>
          </span>
        </div>
      )}

      {notice && (
        <div className={cn("flex items-center justify-between gap-3 rounded-lg border px-4 py-2 text-[13px] text-fg", notice.ok ? "border-good/30 bg-good/10" : "border-bad/30 bg-bad/10")}>
          <span>{notice.text}</span>
          <button className="text-fg-muted hover:text-fg" onClick={() => setNotice(null)}>Dismiss</button>
        </div>
      )}

      <Panel>
        {clients.length === 0 ? (
          <EmptyState
            title="No clients yet"
            action={
              <div className="flex gap-2">
                {can.importExport && (
                  <Button size="sm" variant="secondary" onClick={() => setModal("import")}>
                    <FileUp /> Import CSV
                  </Button>
                )}
                <Button size="sm" variant="primary" onClick={() => setModal("add")}>
                  <UserPlus /> Add client
                </Button>
              </div>
            }
          >
            Add them one at a time, or import a CSV from a spreadsheet or another CRM.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-[13px]">
              <thead className="font-mono text-[11px] text-fg-faint">
                <tr className="border-b border-line">
                  <th className="w-10 px-4 py-2.5">
                    <input
                      type="checkbox"
                      aria-label="Select all shown"
                      checked={allShownSelected}
                      onChange={(e) => setSelected(e.target.checked ? new Set(shown.slice(0, limit).map((c) => c.id)) : new Set())}
                      className="size-3.5 accent-[var(--color-brand)]"
                    />
                  </th>
                  <th className="px-3 py-2.5 font-normal">Client</th>
                  <th className="px-3 py-2.5 font-normal">Email</th>
                  <th className="px-3 py-2.5 font-normal">Phone</th>
                  <th className="px-3 py-2.5 font-normal">Company</th>
                  <th className="px-3 py-2.5 font-normal">Industry</th>
                  <th className="px-3 py-2.5 font-normal">Availability</th>
                  <th className="px-3 py-2.5 font-normal">Status</th>
                  {columns.map((c, i) => (
                    <th key={c.id} className="group min-w-[140px] px-3 py-2.5 font-normal">
                      <span className="flex items-center gap-1">
                        <button onClick={() => setEditCol(c)} className="flex items-center gap-1 text-fg-muted hover:text-fg" title="Edit column">
                          {c.label} <Pencil className="size-3 opacity-0 group-hover:opacity-100" />
                        </button>
                        <span className="ml-auto flex opacity-0 group-hover:opacity-100">
                          {i > 0 && (
                            <button aria-label={`Move ${c.label} left`} onClick={() => start(async () => { await moveColumn(c.id, -1); router.refresh(); })} className="rounded p-0.5 hover:bg-white/[0.06]">
                              <ChevronLeft className="size-3" />
                            </button>
                          )}
                          {i < columns.length - 1 && (
                            <button aria-label={`Move ${c.label} right`} onClick={() => start(async () => { await moveColumn(c.id, 1); router.refresh(); })} className="rounded p-0.5 hover:bg-white/[0.06]">
                              <ChevronRight className="size-3" />
                            </button>
                          )}
                        </span>
                      </span>
                    </th>
                  ))}
                  <th className="px-3 py-2.5 font-normal">
                    <button onClick={() => setModal("column")} className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-fg-faint hover:bg-white/[0.06] hover:text-fg" aria-label="Add column">
                      <Plus className="size-3.5" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5 font-normal">Next meeting</th>
                  <th className="px-4 py-2.5 text-right font-normal">Added</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.slice(0, limit).map((c) => {
                  const st = statusOverride[c.id] ?? c.status;
                  return (
                    <tr key={c.id} className={cn("hover:bg-white/[0.02]", selected.has(c.id) && "bg-brand/[0.04]")}>
                      <td className="px-4 py-1.5">
                        <input
                          type="checkbox"
                          aria-label={`Select ${clientLabel(c)}`}
                          checked={selected.has(c.id)}
                          onChange={(e) => {
                            const next = new Set(selected);
                            if (e.target.checked) next.add(c.id);
                            else next.delete(c.id);
                            setSelected(next);
                          }}
                          className="size-3.5 accent-[var(--color-brand)]"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <Link href={`/crm/clients/${c.id}`} className="font-medium text-fg hover:text-brand">
                          {clientLabel(c)}
                        </Link>
                        {c.followup && (
                          <span title={`Follow-ups ${c.followup.status === "paused" ? "paused" : `on, ${CADENCES[c.followup.cadence].label.toLowerCase()}`}`} className={cn("ml-1.5 inline-flex translate-y-[2px]", c.followup.status === "paused" ? "text-fg-faint" : "text-brand")}>
                            <Mail className="size-3.5" />
                          </span>
                        )}
                      </td>
                      <td className="max-w-[220px] truncate px-3 py-1.5 text-fg-muted">{c.email ?? <span className="text-fg-faint">—</span>}</td>
                      <td className="whitespace-nowrap px-3 py-1.5 font-mono text-[12px] text-fg-muted">{c.phone ?? <span className="text-fg-faint">—</span>}</td>
                      <td className="max-w-[180px] truncate px-3 py-1.5 text-fg-muted">{c.company ?? <span className="text-fg-faint">—</span>}</td>
                      <td className="max-w-[160px] truncate px-3 py-1.5 text-fg-muted">{c.industry ?? <span className="text-fg-faint">—</span>}</td>
                      <td className="whitespace-nowrap px-3 py-1.5">
                        <AvailabilitySelect clientId={c.id} value={c.availability} label={`Availability of ${clientLabel(c)}`} />
                      </td>
                      <td className="px-3 py-1.5">
                        <select
                          aria-label={`Status of ${clientLabel(c)}`}
                          value={st}
                          onChange={(e) => {
                            const v = e.target.value as ClientStatus;
                            // Callback asks when first; the status changes once a time is saved
                            if (v === "callback") return setCallbackFor(c);
                            setStatusOverride({ ...statusOverride, [c.id]: v });
                            start(async () => {
                              const r = await setClientField(c.id, "status", v);
                              if (!r.ok) setStatusOverride({ ...statusOverride, [c.id]: c.status });
                            });
                          }}
                          className={cn(selectClass, TONE_TEXT[STATUS_TONE[st]])}
                        >
                          {CLIENT_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {STATUS_LABEL[s]}
                            </option>
                          ))}
                        </select>
                        {st === "callback" && (
                          <button onClick={() => setCallbackFor(c)} title="Change the callback time" className={cn("block whitespace-nowrap px-1.5 font-mono text-[11px] hover:underline", c.callback_at && Date.parse(c.callback_at) < now ? "text-bad" : "text-fg-faint")}>
                            {c.callback_at ? DateTime.fromISO(c.callback_at).setZone(settings.timezone).toFormat("ccc LLL d, h:mm a") : "Set a time"}
                          </button>
                        )}
                      </td>
                      {columns.map((col) => (
                        <td key={col.id} className="px-3 py-1.5">
                          <CustomCell clientId={c.id} column={col} value={c.custom[col.id]} />
                        </td>
                      ))}
                      <td />
                      <td className="whitespace-nowrap px-3 py-1.5 text-[12px]">
                        {c.next_meeting ? (
                          <span className="flex items-center gap-2">
                            <span className="text-fg-muted">{DateTime.fromISO(c.next_meeting.starts_at).setZone(settings.timezone).toFormat("LLL d, h:mm a")}</span>
                            <MeetingBadge meeting={c.next_meeting} timezone={settings.timezone} now={now} />
                          </span>
                        ) : (
                          <span className="text-fg-faint">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-1.5 text-right font-mono text-[11px] text-fg-faint">{DateTime.fromISO(c.created_at).toFormat("LLL d, yyyy")}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {shown.length === 0 && <EmptyState title="No clients match">Try a different search or filter.</EmptyState>}
            {shown.length > limit && (
              <div className="border-t border-line px-4 py-3 text-center">
                <Button size="sm" variant="ghost" onClick={() => setLimit(limit + PAGE)}>
                  Show more ({(shown.length - limit).toLocaleString()} left)
                </Button>
              </div>
            )}
          </div>
        )}
      </Panel>
      <p className="font-mono text-[11px] text-fg-faint">
        {shown.length.toLocaleString()} of {clients.length.toLocaleString()} clients
      </p>

      <CallbackForm client={callbackFor} timezone={settings.timezone} onClose={() => setCallbackFor(null)} onSaved={() => callbackFor && setStatusOverride({ ...statusOverride, [callbackFor.id]: "callback" })} />
      <ClientForm open={modal === "add"} onClose={() => setModal(null)} timezone={settings.timezone} />
      <CsvImport open={modal === "import"} onClose={() => setModal(null)} columns={columns} />
      {infoCopy && <InfoEmailSettingsForm open={modal === "info"} onClose={() => setModal(null)} copy={infoCopy} />}
      {followUpCopy && <FollowUpCopyForm open={modal === "copy"} onClose={() => setModal(null)} copy={followUpCopy} />}
      <BulkFollowUp
        open={modal === "followup"}
        onClose={() => setModal(null)}
        clientIds={[...selected]}
        onDone={(m) => {
          setModal(null);
          setSelected(new Set());
          setNotice({ ok: true, text: m });
          router.refresh();
        }}
      />
      <ColumnEditor open={modal === "column" || !!editCol} column={editCol} onClose={() => { setModal(null); setEditCol(null); router.refresh(); }} />
    </div>
  );
}
