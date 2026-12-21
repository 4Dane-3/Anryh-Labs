import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import type { CrmContext } from "@/lib/crm/agency";
import type { CrmClient } from "@/lib/crm/types";
import { CLIENT_FIELDS, count, MAX_ITEMS, type Change, type ClientField } from "@/lib/crm/ask/core";

// The button on an Ask Migz card. It runs the CRM's own actions (the ones the Clients and Calendar pages use, with
// their permission checks), on the records the card listed and only those that belong to the person's agency.

type Said = { ok: true; message?: string } | { ok: false; error: string };
/** The CRM's server actions this uses, passed in by the action so tests can stand in for them. */
export type CrmActions = {
  deleteClients: (ids: string[]) => Promise<{ ok: true; deleted: number; trashId: string | null } | { ok: false; error: string }>;
  deleteTask: (id: string) => Promise<Said>;
  deleteNote: (id: number, clientId: string) => Promise<Said>;
  deleteMeeting: (id: string) => Promise<Said>;
  setTaskDone: (id: string, done: boolean) => Promise<Said>;
  setClientField: (id: string, field: string, value: unknown) => Promise<Said>;
  setCallback: (id: string, at: string, note?: string) => Promise<Said>;
  addNote: (id: string, body: string) => Promise<Said>;
  addTask: (input: { clientId: string; title: string; dueOn: string }) => Promise<Said>;
  setFollowUpState: (id: string, action: "stop") => Promise<Said>;
  saveClient: (input: { id?: string; status?: string } & Partial<Record<ClientField, string>>) => Promise<Said>;
};
export type Applied = { ok: true; message: string; /** Undo a client delete with this */ trashId?: string } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const CLIENT = ["client", "clients"] as const;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const TABLE = { delete_clients: "crm_clients", set_field: "crm_clients", callback: "crm_clients", add_note: "crm_clients", add_task: "crm_clients", stop_followups: "crm_clients", save_client: "crm_clients", delete_tasks: "crm_tasks", finish_tasks: "crm_tasks", delete_notes: "crm_notes", delete_meetings: "crm_meetings" } as const satisfies Record<Change["kind"], string>;

/** Which of these records are still there and belong to this agency. */
async function owned(agencyId: string, table: string, ids: string[]) {
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabaseAdmin.from(table).select(table === "crm_notes" ? "id, client_id" : table === "crm_clients" ? "*" : "id").eq("agency_id", agencyId).in("id", ids.slice(i, i + 200)).overrideTypes<Record<string, unknown>[], { merge: false }>();
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
  }
  return rows;
}

/** Does it to each, a few at a time, and says how it went. */
async function each<T>(rows: T[], run: (row: T) => Promise<Said>, done: (n: number) => string): Promise<Applied> {
  let ok = 0;
  let problem = "";
  for (let i = 0; i < rows.length; i += 5) {
    for (const r of await Promise.all(rows.slice(i, i + 5).map((x) => run(x).catch(() => ({ ok: false as const, error: "Something went wrong." }))))) {
      if (r.ok) ok++;
      else problem ||= r.error;
    }
  }
  if (!ok) return { ok: false, error: problem };
  return { ok: true, message: problem ? `${done(ok)} ${rows.length - ok} didn't work: ${problem}` : done(ok) };
}

export async function applyChange(ctx: Pick<CrmContext, "agency">, raw: { change?: unknown; ids?: unknown }, act: CrmActions): Promise<Applied> {
  const change = (raw?.change && typeof raw.change === "object" ? raw.change : {}) as Change;
  const bad = { ok: false as const, error: "Couldn't read that card. Ask Migz again." };
  if (!Object.hasOwn(TABLE, String(change.kind)) || !Array.isArray(raw.ids)) return bad;
  const table = TABLE[change.kind];
  const ids = [...new Set(raw.ids.filter((x): x is string => typeof x === "string" && (table === "crm_notes" ? /^\d{1,18}$/ : UUID).test(x)))];
  if (ids.length !== raw.ids.length) return bad;

  if (change.kind === "save_client") {
    const values = Object.fromEntries((Object.keys(CLIENT_FIELDS) as ClientField[]).filter((k) => typeof change.values?.[k] === "string").map((k) => [k, text(change.values[k], 200)]));
    if (!ids.length) {
      const r = await act.saveClient(values);
      return r.ok ? { ok: true, message: "Client added." } : r;
    }
    if (ids.length !== 1) return bad;
    const [now] = (await owned(ctx.agency.id, table, ids)) as unknown as CrmClient[];
    if (!now) return { ok: false, error: "That client is gone." };
    // The form saves every field, so start from what's there now and change only what the card said
    const r = await act.saveClient({ id: now.id, name: now.name ?? "", company: now.company ?? "", email: now.email ?? "", phone: now.phone ?? "", industry: now.industry ?? "", status: now.status, ...values });
    return r.ok ? { ok: true, message: "Saved." } : r;
  }

  if (!ids.length) return bad;
  if (change.kind !== "delete_clients" && ids.length > MAX_ITEMS) return { ok: false, error: `That's more than ${MAX_ITEMS} at once.` };
  const rows = await owned(ctx.agency.id, table, ids);
  const id = (r: Record<string, unknown>) => String(r.id);
  if (!rows.length) return { ok: false, error: "Those are already gone." };
  const gone = ids.length - rows.length;
  const finish = (r: Applied): Applied => (r.ok && gone ? { ...r, message: `${r.message} ${gone} ${gone === 1 ? "was" : "were"} already gone.` } : r);

  switch (change.kind) {
    case "delete_clients": {
      const r = await act.deleteClients(rows.map(id));
      return r.ok ? finish({ ok: true, message: `Deleted ${count(r.deleted, CLIENT)}.`, ...(r.trashId ? { trashId: r.trashId } : {}) }) : r;
    }
    case "delete_tasks":
      return finish(await each(rows, (r) => act.deleteTask(id(r)), (n) => `Deleted ${count(n, ["task", "tasks"])}.`));
    case "delete_notes":
      return finish(await each(rows, (r) => act.deleteNote(Number(r.id), String(r.client_id)), (n) => `Deleted ${count(n, ["note", "notes"])}.`));
    case "delete_meetings":
      return finish(await each(rows, (r) => act.deleteMeeting(id(r)), (n) => `Deleted ${count(n, ["meeting", "meetings"])}.`));
    case "finish_tasks":
      return finish(await each(rows, (r) => act.setTaskDone(id(r), true), (n) => `Ticked off ${count(n, ["task", "tasks"])}.`));
    case "stop_followups":
      return finish(await each(rows, (r) => act.setFollowUpState(id(r), "stop"), (n) => `Stopped follow-ups for ${count(n, CLIENT)}.`));
    case "set_field":
      return finish(await each(rows, (r) => act.setClientField(id(r), text(change.field, 60), text(change.value, 2000)), (n) => `Saved for ${count(n, CLIENT)}.`));
    case "callback":
      return finish(await each(rows, (r) => act.setCallback(id(r), text(change.at, 16), text(change.note, 2000)), () => "Callback set."));
    case "add_note":
      return finish(await each(rows, (r) => act.addNote(id(r), text(change.body, 5000)), (n) => `Note added to ${count(n, CLIENT)}.`));
    case "add_task":
      return finish(await each(rows, (r) => act.addTask({ clientId: id(r), title: text(change.title, 200), dueOn: text(change.dueOn, 10) }), (n) => `Task added for ${count(n, CLIENT)}.`));
  }
}
