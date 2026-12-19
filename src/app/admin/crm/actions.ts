"use server";

import { revalidatePath } from "next/cache";
import { DateTime, IANAZone } from "luxon";
import { getCrm, need } from "@/lib/crm/agency";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { phoneDigits } from "@/lib/crm/csv";
import { getSettings } from "@/lib/crm/data";
import { phoneLink } from "@/lib/crm/phone-meeting";
import { appUrl, describeOutcome, sendMeetingEmail } from "@/lib/crm/email";
import { deleteZoomMeeting, upsertZoomMeeting, zoomReady } from "@/lib/crm/zoom";
import { roomReady } from "@/lib/room/server";
import { roomUrl, usesRoom } from "@/lib/room/core";
import {
  CLIENT_STATUSES,
  clientLabel,
  dayIn,
  MEETING_OUTCOMES,
  NEXT_STEPS,
  type MeetingOutcome,
  type NextStep,
  COLUMN_TYPES,
  OPTION_COLORS,
  type ClientStatus,
  type ColumnType,
  type CrmColumn,
  type CrmMeeting,
  type CustomValue,
  type ImportRow,
  type OptionColor,
  normalizeIndustry,
  isAvailability,
  parseAvailability,
} from "@/lib/crm/types";
import { callbackSetText, tellAgency } from "@/lib/crm/slack";
import { trashClients, undoTrash } from "@/lib/crm/trash";

type Result<T = object> = ({ ok: true; message?: string } & T) | { ok: false; error: string };

/** The signed-in CRM user and their agency (every read and write below is scoped to ctx.agency.id). */
async function crm() {
  return getCrm().catch(() => null);
}
const SIGNED_OUT = "Sign in to the CRM again.";

const refresh = (clientId?: string) => {
  revalidatePath("/crm/clients");
  revalidatePath("/crm/calendar");
  if (clientId) revalidatePath(`/crm/clients/${clientId}`);
};

const clean = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "") || null;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);

/** Ends a client's follow-up emails (a meeting got set, they became a client, or were marked lost). No-op before the migration. */
async function stopFollowUps(ag: string, clientId: string, reason: string, keepMonthly = false) {
  let q = supabaseAdmin.from("crm_followups").update({ status: "stopped", stop_reason: reason, next_send_at: null, updated_at: new Date().toISOString() }).eq("agency_id", ag).eq("client_id", clientId).in("status", ["active", "paused"]);
  if (keepMonthly) q = q.neq("cadence", "monthly");
  await q;
}

/** The industry column isn't there yet (migration 20261222000000 not applied). */
const noIndustryColumn = (e: { code?: string; message?: string } | null) => !!e && (e.code === "PGRST204" || e.code === "42703") && /industry/.test(e.message ?? "");

/** The reference column isn't there yet (migration 20261225000000 not applied). */
const noReferenceColumn = (e: { code?: string; message?: string } | null) => !!e && (e.code === "PGRST204" || e.code === "42703") && /reference/.test(e.message ?? "");

/** The availability column isn't there yet (migration 20270106000000 not applied). */
const noAvailabilityColumn = (e: { code?: string; message?: string } | null) => !!e && (e.code === "PGRST204" || e.code === "42703") && /availability/.test(e.message ?? "");
const AVAILABILITY_MIGRATION = "Apply the CRM availability migration (20270106000000_crm_availability.sql) first.";

function dupeError(e: { code?: string; message?: string }) {
  if (e.code !== "23505") return null;
  return /phone/.test(e.message ?? "") ? "A client with that phone number already exists." : "A client with that email already exists.";
}

// ---------- Clients ----------

export async function saveClient(input: { id?: string; name?: string; email?: string; phone?: string; company?: string; industry?: string; reference?: string; availability?: string; status?: string }): Promise<Result<{ id: string }>> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const name = clean(input.name);
  const company = clean(input.company);
  if (!name && !company) return { ok: false, error: "Add a company or a contact name." };
  const email = clean(input.email)?.toLowerCase() ?? null;
  if (email && !EMAIL.test(email)) return { ok: false, error: "That email doesn't look right." };
  const phone = clean(input.phone, 40);
  if (phone && phoneDigits(phone).length < 7) return { ok: false, error: "That phone number looks too short." };
  const status = (CLIENT_STATUSES as readonly string[]).includes(input.status ?? "") ? (input.status as ClientStatus) : "lead";
  const industry = normalizeIndustry(input.industry);
  // Who referred us to them; only written when the form sends it
  const reference = input.reference === undefined ? undefined : clean(input.reference, 120);
  // Which days to call them; only written when the form sends it, blank clears it
  const availability = input.availability === undefined ? undefined : isAvailability(input.availability) ? input.availability : null;
  const write = (row: Record<string, unknown>) => (input.id ? supabaseAdmin.from("crm_clients").update(row).eq("agency_id", ag).eq("id", input.id) : supabaseAdmin.from("crm_clients").insert({ ...row, agency_id: ag })).select("id").single();
  // Callback needs a time, which setCallback sets right after; any other status ends a planned callback
  const row = { name, email, phone, company, industry, ...(reference === undefined ? {} : { reference }), ...(availability === undefined ? {} : { availability }), status, ...(status === "callback" ? {} : callbackCleared()), updated_at: new Date().toISOString() };
  let { data, error } = await write(row);
  if (noAvailabilityColumn(error)) {
    if (availability) return { ok: false, error: AVAILABILITY_MIGRATION };
    delete (row as { availability?: unknown }).availability;
    ({ data, error } = await write(row));
  }
  if (noReferenceColumn(error)) {
    if (reference) return { ok: false, error: "Apply the CRM reference migration (20261225000000_crm_reference.sql) first." };
    delete (row as { reference?: unknown }).reference;
    ({ data, error } = await write(row));
  }
  if (noCallbackColumns(error)) {
    if (status === "callback") return { ok: false, error: "Apply the callbacks migration (20261223000000_crm_callbacks.sql) first." };
    ({ data, error } = await write(withoutCallback(row)));
  }
  if (noIndustryColumn(error)) {
    if (industry) return { ok: false, error: "Apply the CRM industry migration (20261222000000_crm_industry.sql) first." };
    ({ data, error } = await write(withoutCallback({ ...row, industry: undefined })));
  }
  if (error || !data) return { ok: false, error: (error && dupeError(error)) ?? "Couldn't save that client." };
  refresh(data.id);
  return { ok: true, id: data.id };
}

/** Sets which days to call one or more clients (a cell in the list, their page, or a selection). Blank clears it. */
export async function setAvailability(ids: string[], value: string): Promise<Result<{ updated: number }>> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  if (value && !isAvailability(value)) return { ok: false, error: "Pick one of the options." };
  const list = [...new Set((Array.isArray(ids) ? ids : []).filter(isUuid))].slice(0, 5000);
  if (!list.length) return { ok: false, error: "Pick at least one client." };
  let updated = 0;
  for (let i = 0; i < list.length; i += 200) {
    const { data, error } = await supabaseAdmin
      .from("crm_clients")
      .update({ availability: value || null, updated_at: new Date().toISOString() })
      .eq("agency_id", ctx.agency.id)
      .in("id", list.slice(i, i + 200))
      .select("id");
    if (error) {
      refresh();
      return { ok: false, error: noAvailabilityColumn(error) ? AVAILABILITY_MIGRATION : updated ? `Stopped after ${updated} clients. Try the rest again.` : "Couldn't save that." };
    }
    updated += data.length;
  }
  refresh(list.length === 1 ? list[0] : undefined);
  return { ok: true, updated };
}

/** Deletes clients (one from their page, or a selection from the list), keeping a copy so it can be undone. */
export async function deleteClients(ids: string[]): Promise<Result<{ deleted: number; trashId: string | null }>> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "delete_clients");
  if (denied) return { ok: false, error: denied };
  try {
    const { trashId, deleted } = await trashClients(ctx.agency.id, [...new Set(ids.filter(isUuid))]);
    refresh();
    return { ok: true, deleted, trashId };
  } catch {
    refresh();
    return { ok: false, error: "Couldn't delete those clients." };
  }
}

export async function deleteClient(id: string) {
  return deleteClients([id]);
}

/** The Undo button after a delete. */
export async function undoDelete(trashId: string): Promise<Result<{ restored: number }>> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "delete_clients");
  if (denied) return { ok: false, error: denied };
  if (!isUuid(trashId)) return { ok: false, error: "Nothing to undo." };
  try {
    const { restored, clientId } = await undoTrash(ctx.agency.id, trashId);
    refresh(clientId);
    return { ok: true, restored };
  } catch (e) {
    return { ok: false, error: e instanceof Error && /too late/.test(e.message) ? e.message : "Couldn't undo that delete." };
  }
}

function coerce(col:Pick<CrmColumn, "type" | "options">, value: unknown): CustomValue | undefined {
  if (value === null || value === "" || value === undefined) return null;
  switch (col.type) {
    case "checkbox":
      return value === true || value === "true" || /^(y|yes|x|1|true|✓)$/i.test(String(value).trim());
    case "number": {
      const n = Number(String(value).replace(/[$,\s]/g, ""));
      return Number.isFinite(n) ? n : undefined;
    }
    case "date": {
      const s = String(value).trim();
      const d = [DateTime.fromISO(s), DateTime.fromFormat(s, "M/d/yyyy"), DateTime.fromFormat(s, "M/d/yy"), DateTime.fromRFC2822(s)].find((x) => x.isValid);
      return d ? d.toISODate() : undefined;
    }
    case "select": {
      const s = String(value).trim();
      return col.options.find((o) => o.value.toLowerCase() === s.toLowerCase())?.value ?? undefined;
    }
    default:
      return String(value).slice(0, 2000);
  }
}

/** One cell from the table: the status or a custom column's value. */
export async function setClientField(clientId: string, field: string, value: unknown): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  if (field === "status") {
    if (!(CLIENT_STATUSES as readonly string[]).includes(String(value))) return { ok: false, error: "Unknown status." };
    if (value === "callback") return { ok: false, error: "Pick a time for the callback." };
    const row = { status: value, ...callbackCleared(), updated_at: new Date().toISOString() };
    let { error } = await supabaseAdmin.from("crm_clients").update(row).eq("agency_id", ag).eq("id", clientId);
    if (noCallbackColumns(error)) ({ error } = await supabaseAdmin.from("crm_clients").update(withoutCallback(row)).eq("agency_id", ag).eq("id", clientId));
    if (error) return { ok: false, error: "Couldn't save that." };
    // A client stops every sequence; lost stops all but the monthly retainer (that's who it's for)
    if (value === "client") await stopFollowUps(ag, clientId, "They're a client now");
    if (value === "lost") await stopFollowUps(ag, clientId, "Marked lost", true);
    refresh(clientId);
    return { ok: true };
  }
  const [{ data: col }, { data: client }] = await Promise.all([
    supabaseAdmin.from("crm_columns").select("type, options").eq("agency_id", ag).eq("id", field).maybeSingle(),
    supabaseAdmin.from("crm_clients").select("custom").eq("agency_id", ag).eq("id", clientId).maybeSingle(),
  ]);
  if (!col || !client) return { ok: false, error: "That column or client is gone." };
  const v = coerce(col as CrmColumn, value);
  if (v === undefined) return { ok: false, error: col.type === "select" ? "Pick one of the options." : `That isn't a valid ${col.type}.` };
  const custom = { ...(client.custom as Record<string, CustomValue>) };
  if (v === null) delete custom[field];
  else custom[field] = v;
  const { error } = await supabaseAdmin.from("crm_clients").update({ custom, updated_at: new Date().toISOString() }).eq("agency_id", ag).eq("id", clientId);
  if (error) return { ok: false, error: "Couldn't save that." };
  refresh(clientId);
  return { ok: true };
}

/** Ends a planned callback. */
const callbackCleared = () => ({ callback_at: null, callback_reminded_at: null });
/** The callback columns aren't there yet (migration 20261223000000 not applied). */
const noCallbackColumns = (e: { code?: string; message?: string } | null) => !!e && (e.code === "PGRST204" || e.code === "42703") && /callback/.test(e.message ?? "");
/** The row without the callback fields, to retry a write before the callbacks migration. */
const withoutCallback = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).filter(([k]) => !k.startsWith("callback_")));

/**
 * Marks a client "Callback" at a time (yyyy-MM-ddTHH:mm in the staff timezone): it shows on the calendar,
 * staff get a Slack ping now, and another an hour before (the crm-reminders cron).
 */
export async function setCallback(clientId: string, local: string, note?: string): Promise<Result<{ at: string }>> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const who = ctx.member.email;
  if (!isUuid(clientId)) return { ok: false, error: "That client is gone." };
  const settings = await getSettings(ag);
  const at = DateTime.fromISO(String(local ?? ""), { zone: settings.timezone });
  if (!at.isValid) return { ok: false, error: "Pick a date and time." };
  if (at.toMillis() < Date.now() - 5 * 60_000) return { ok: false, error: "That time has already passed." };
  if (at.toMillis() > Date.now() + 366 * 86_400_000) return { ok: false, error: "Pick a time within the next year." };
  const iso = at.toUTC().toISO()!;
  const { data: before } = await supabaseAdmin.from("crm_clients").select("callback_at").eq("agency_id", ag).eq("id", clientId).maybeSingle();
  const { data, error } = await supabaseAdmin
    .from("crm_clients")
    .update({ status: "callback", callback_at: iso, callback_reminded_at: null, updated_at: new Date().toISOString() }).eq("agency_id", ag)
    .eq("id", clientId)
    .select("id, name, company, phone")
    .maybeSingle();
  if (noCallbackColumns(error) || error?.code === "23514") return { ok: false, error: "Apply the callbacks migration (20261223000000_crm_callbacks.sql) first." };
  if (error) return { ok: false, error: "Couldn't save the callback." };
  if (!data) return { ok: false, error: "That client is gone." };
  const text = clean(note, 2000);
  await supabaseAdmin.from("crm_notes").insert({ agency_id: ag, client_id: clientId, body: `Callback set for ${at.toFormat("ccc, LLL d 'at' h:mm a")}${text ? `: ${text}` : "."}`, author: who });
  const moved = !!before?.callback_at && before.callback_at !== iso;
  await tellAgency(ag, callbackSetText(data, iso, settings.timezone, moved)).catch((e) => console.error("crm callback slack failed", e));
  refresh(clientId);
  return { ok: true, at: iso };
}

/**
 * CSV import (the browser parses the file and maps its columns). Skips rows without a name, with a bad
 * email, and anyone already in the list by email or phone, including repeats inside the file itself.
 */
export async function importClients(rows: ImportRow[]): Promise<Result<{ imported: number; duplicates: number; invalid: number; cleaned: number }>> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "import_export");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const who = ctx.member.email;
  if (!Array.isArray(rows) || rows.length > 2000) return { ok: false, error: "Send at most 2,000 rows at a time." };

  const [{ data: existing }, { data: cols }] = await Promise.all([
    supabaseAdmin.from("crm_clients").select("name, company, email, phone").eq("agency_id", ag).limit(50000),
    supabaseAdmin.from("crm_columns").select("id, type, options").eq("agency_id", ag),
  ]);
  const emails = new Set((existing ?? []).map((c) => c.email?.toLowerCase()).filter(Boolean));
  const phones = new Set((existing ?? []).map((c) => c.phone && phoneDigits(c.phone)).filter(Boolean));
  const colById = new Map((cols ?? []).map((c) => [c.id, c as CrmColumn]));
  // Clients with no email or phone are matched on name + company, so importing the same list twice doesn't double it
  const nameKey = (name: string | null, company: string | null) => `${name?.toLowerCase() ?? ""}|${company?.toLowerCase() ?? ""}`;
  const names = new Set((existing ?? []).filter((c) => !c.email && !c.phone).map((c) => nameKey(c.name, c.company)));

  let duplicates = 0;
  let invalid = 0;
  let cleaned = 0;
  const insert: { row: Record<string, unknown>; note: string | null }[] = [];
  for (const r of rows) {
    const name = clean(r.name);
    const company = clean(r.company);
    if (!name && !company) {
      invalid++;
      continue;
    }
    // An email or phone that isn't one ("Not verified", "n/a") is left blank, and kept in a note
    const kept: string[] = [];
    const emailRaw = clean(r.email);
    const email = emailRaw && EMAIL.test(emailRaw.toLowerCase()) ? emailRaw.toLowerCase() : null;
    if (emailRaw && !email) kept.push(`Email in the CSV: ${emailRaw}`);
    const phoneRaw = clean(r.phone, 40);
    const digits = phoneRaw ? phoneDigits(phoneRaw) : "";
    const phone = digits.length >= 7 && digits.length <= 15 ? phoneRaw : null;
    if (phoneRaw && !phone) kept.push(`Phone in the CSV: ${phoneRaw}`);
    if (kept.length) cleaned++;
    // Wording we can't place ("Tue and Thu") is kept in a note rather than guessed
    const availabilityRaw = clean(r.availability);
    const availability = parseAvailability(availabilityRaw);
    if (availabilityRaw && !availability) kept.push(`Availability in the CSV: ${availabilityRaw}`);

    const key = nameKey(name, company);
    if ((email && emails.has(email)) || (phone && phones.has(digits)) || (!email && !phone && names.has(key))) {
      duplicates++;
      continue;
    }
    if (email) emails.add(email);
    if (phone) phones.add(digits);
    if (!email && !phone) names.add(key);
    const custom: Record<string, CustomValue> = {};
    for (const [id, raw] of Object.entries(r.custom ?? {})) {
      const col = colById.get(id);
      const v = col ? coerce(col, raw) : undefined;
      if (v !== undefined && v !== null) custom[id] = v;
    }
    const status = (CLIENT_STATUSES as readonly string[]).find((s) => s === r.status?.trim().toLowerCase()) ?? "lead";
    const note = [clean(r.note, 10000), ...kept].filter(Boolean).join("\n\n") || null;
    const industry = normalizeIndustry(r.industry);
    insert.push({ row: { name, email, phone, company, ...(industry ? { industry } : {}), ...(availability ? { availability } : {}), status, custom, source: "csv" }, note });
  }

  let imported = 0;
  for (let i = 0; i < insert.length; i += 500) {
    const batch = insert.slice(i, i + 500);
    const { data, error } = await supabaseAdmin.from("crm_clients").insert(batch.map((b) => ({ ...b.row, agency_id: ag }))).select("id");
    if (noIndustryColumn(error)) {
      refresh();
      return { ok: false, error: `Stopped after ${imported} rows: apply the CRM industry migration (20261222000000_crm_industry.sql) to import an Industry column.` };
    }
    if (noAvailabilityColumn(error)) {
      refresh();
      return { ok: false, error: `Stopped after ${imported} rows: apply the CRM availability migration (20270106000000_crm_availability.sql) to import an Availability column.` };
    }
    let ids: (string | null)[] = (data ?? []).map((d) => d.id);
    if (error) {
      // Someone was added meanwhile: fall back to one at a time so the rest still go in
      ids = [];
      for (const b of batch) {
        const one = await supabaseAdmin.from("crm_clients").insert({ ...b.row, agency_id: ag }).select("id").single();
        // Only a clash with the unique email/phone index is a duplicate; anything else stops the import
        if (one.error && one.error.code !== "23505") {
          refresh();
          return { ok: false, error: `Stopped after ${imported + ids.filter(Boolean).length} rows: ${one.error.message}` };
        }
        if (one.error) duplicates++;
        ids.push(one.data?.id ?? null);
      }
    }
    imported += ids.filter(Boolean).length;
    const notes = batch.flatMap((b, j) => (b.note && ids[j] ? [{ agency_id: ag, client_id: ids[j], body: b.note, author: `${who} (CSV import)` }] : []));
    if (notes.length) await supabaseAdmin.from("crm_notes").insert(notes);
  }
  refresh();
  return { ok: true, imported, duplicates, invalid, cleaned };
}

// ---------- Custom columns ----------

function cleanOptions(type: ColumnType, options: unknown) {
  if (type !== "select" || !Array.isArray(options)) return [];
  const seen = new Set<string>();
  return options
    .map((o) => ({ value: clean((o as { value?: unknown })?.value, 60), color: (OPTION_COLORS as readonly string[]).includes((o as { color?: string })?.color ?? "") ? ((o as { color: OptionColor }).color) : "neutral" }))
    .filter((o): o is { value: string; color: OptionColor } => !!o.value && !seen.has(o.value.toLowerCase()) && !!seen.add(o.value.toLowerCase()))
    .slice(0, 30);
}

export async function saveColumn(input: { id?: string; label: string; type: string; options?: { value: string; color: string }[] }): Promise<Result<{ column: CrmColumn }>> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const label = clean(input.label, 60);
  if (!label) return { ok: false, error: "Name the column." };
  if (!(COLUMN_TYPES as readonly string[]).includes(input.type)) return { ok: false, error: "Pick a column type." };
  const type = input.type as ColumnType;
  const options = cleanOptions(type, input.options);
  if (type === "select" && !options.length) return { ok: false, error: "Add at least one option." };
  let res;
  if (input.id) {
    res = await supabaseAdmin.from("crm_columns").update({ label, options }).eq("agency_id", ag).eq("id", input.id).select("id, label, type, options, position").single();
  } else {
    const { data: last } = await supabaseAdmin.from("crm_columns").select("position").eq("agency_id", ag).order("position", { ascending: false }).limit(1).maybeSingle();
    res = await supabaseAdmin.from("crm_columns").insert({ agency_id: ag, label, type, options, position: (last?.position ?? -1) + 1 }).select("id, label, type, options, position").single();
  }
  if (res.error) return { ok: false, error: "Couldn't save that column." };
  refresh();
  return { ok: true, column: res.data as CrmColumn };
}

/** Removes the column. Its values stay on the client rows, unseen, until a client is next saved. */
export async function deleteColumn(id: string): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const { error } = await supabaseAdmin.from("crm_columns").delete().eq("agency_id", ag).eq("id", id);
  if (error) return { ok: false, error: "Couldn't delete that column." };
  refresh();
  return { ok: true };
}

export async function moveColumn(id: string, dir: -1 | 1): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const { data } = await supabaseAdmin.from("crm_columns").select("id, position").eq("agency_id", ag).order("position").order("created_at");
  const list = data ?? [];
  const i = list.findIndex((c) => c.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return { ok: true };
  [list[i], list[j]] = [list[j], list[i]];
  await Promise.all(list.map((c, k) => supabaseAdmin.from("crm_columns").update({ position: k }).eq("agency_id", ag).eq("id", c.id)));
  refresh();
  return { ok: true };
}

// ---------- Notes ----------

export async function addNote(clientId: string, body: string): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const who = ctx.member.email;
  const text = clean(body, 10000);
  if (!text) return { ok: false, error: "Write something first." };
  const { error } = await supabaseAdmin.from("crm_notes").insert({ agency_id: ag, client_id: clientId, body: text, author: who });
  if (error) return { ok: false, error: "Couldn't save that note." };
  refresh(clientId);
  return { ok: true };
}

export async function deleteNote(id: number, clientId: string): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const { error } = await supabaseAdmin.from("crm_notes").delete().eq("agency_id", ag).eq("id", id);
  if (error) return { ok: false, error: "Couldn't delete that note." };
  refresh(clientId);
  return { ok: true };
}

// ---------- Meetings ----------

export type MeetingInput = {
  id?: string;
  clientId: string;
  title: string;
  date: string; // yyyy-MM-dd in `timezone`
  time: string; // HH:mm in `timezone`
  minutes: number;
  timezone: string;
  meetingUrl?: string;
  meetingDetails?: string;
  description?: string;
  zoom?: boolean; // create a Zoom meeting for it (needs the Zoom env vars)
  room?: boolean; // hold it in our own video room (needs the LiveKit env vars)
  phone?: string; // hold it over the phone: the number we'll call
  send: boolean; // email the invite (or the update) now
};

export async function saveMeeting(input: MeetingInput): Promise<Result<{ id: string }>> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  if (!isUuid(input.clientId)) return { ok: false, error: "Pick a client." };
  const title = clean(input.title);
  if (!title) return { ok: false, error: "Give the meeting a title." };
  if (!IANAZone.isValidZone(input.timezone)) return { ok: false, error: "Pick a timezone." };
  const minutes = Math.round(Number(input.minutes));
  if (!(minutes >= 5 && minutes <= 480)) return { ok: false, error: "Length must be 5 minutes to 8 hours." };
  const start = DateTime.fromISO(`${input.date}T${input.time}`, { zone: input.timezone });
  if (!start.isValid) return { ok: false, error: "Pick a date and time." };
  const tel = input.phone === undefined ? null : phoneLink(input.phone);
  if (input.phone !== undefined && !tel) return { ok: false, error: input.phone.trim() ? "That phone number doesn't look right." : "Add the number to call." };
  let meetingUrl = tel ?? clean(input.meetingUrl, 1000);
  if (meetingUrl && !tel && !/^https?:\/\//i.test(meetingUrl)) meetingUrl = `https://${meetingUrl}`;
  if (meetingUrl) {
    try {
      new URL(meetingUrl);
    } catch {
      return { ok: false, error: "That meeting link doesn't look right." };
    }
  }

  const [{ data: client }, previous] = await Promise.all([
    supabaseAdmin.from("crm_clients").select("id, name, company, email, status").eq("agency_id", ag).eq("id", input.clientId).maybeSingle(),
    input.id ? supabaseAdmin.from("crm_meetings").select("*").eq("agency_id", ag).eq("id", input.id).maybeSingle().then((r) => r.data as CrmMeeting | null) : Promise.resolve(null),
  ]);
  if (!client) return { ok: false, error: "That client is gone." };
  if (input.send && !client.email) return { ok: false, error: `${clientLabel(client)} has no email. Add one, or save without sending.` };
  if (input.id && !previous) return { ok: false, error: "That meeting is gone." };

  const startsAt = start.toUTC().toISO()!;
  const endsAt = start.plus({ minutes }).toUTC().toISO()!;
  let meetingDetails = tel ? null : clean(input.meetingDetails, 2000); // a passcode means nothing on a phone call
  let zoomId = previous?.zoom_meeting_id ?? null;
  if (input.zoom) {
    if (!zoomReady() || !ctx.agency.is_home) return { ok: false, error: "Zoom isn't connected for your agency. Paste your meeting link instead." };
    try {
      const z = await upsertZoomMeeting({ id: zoomId, topic: title, startsAt, minutes, timezone: input.timezone });
      zoomId = z.id;
      meetingUrl = z.joinUrl;
      meetingDetails = z.details;
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Zoom didn't create the meeting." };
    }
  }

  // Our own video room: its link is made from the meeting's token, so a new meeting gets its token here
  let token = previous?.token;
  if (input.room) {
    if (!ctx.agency.is_home || !(roomReady() || (previous && usesRoom(previous)))) return { ok: false, error: "The video room isn't connected. Paste a meeting link instead." };
    token ??= (crypto.randomUUID() + crypto.randomUUID()).replaceAll("-", "");
    meetingUrl = roomUrl(appUrl(), token);
    meetingDetails = null;
  }
  // Moved off Zoom: that meeting would otherwise sit on our Zoom calendar
  if ((input.room || tel) && zoomId) {
    if (zoomReady()) await deleteZoomMeeting(zoomId).catch(() => {});
    zoomId = null;
  }

  const booked = !!tel && !client.email && previous?.status !== "cancelled";
  const timeChanged = !previous || previous.starts_at !== startsAt || previous.ends_at !== endsAt;
  const row = {
    client_id: client.id,
    title,
    starts_at: startsAt,
    ends_at: endsAt,
    timezone: input.timezone,
    meeting_url: meetingUrl,
    meeting_details: meetingDetails,
    description: clean(input.description, 4000),
    zoom_meeting_id: zoomId,
    // A new time needs a fresh confirmation, and a fresh reminder
    ...(previous && timeChanged && previous.status === "confirmed" ? { status: "invited", confirmed_at: null } : {}),
    // A new time gets fresh reminders, and moving a past meeting to a new time clears what happened at it
    ...(previous && timeChanged ? { reminder_sent_at: null, hour_reminder_sent_at: null, nudge_sent_at: null, outcome: null, outcome_at: null, rebook_sent_at: null, reschedule_requested_at: null } : {}),
    // Each invite or update that goes out gets its own nudge if it sits unconfirmed
    ...(previous && input.send ? { sequence: previous.sequence + 1, nudge_sent_at: null } : {}),
    // Agreed on the phone with someone who has no email: there's no invite to confirm, so it's booked as it is
    ...(booked ? { status: "confirmed" as const, confirmed_at: previous?.confirmed_at ?? new Date().toISOString() } : {}),
  };
  const res = previous
    ? await supabaseAdmin.from("crm_meetings").update(row).eq("agency_id", ag).eq("id", previous.id).select("*").single()
    : await supabaseAdmin.from("crm_meetings").insert({ ...row, agency_id: ag, ...(token ? { token } : {}) }).select("*").single();
  if (res.error) return { ok: false, error: "Couldn't save that meeting." };
  let meeting = res.data as CrmMeeting;

  if (client.status === "lead" || client.status === "called" || client.status === "contacted") await supabaseAdmin.from("crm_clients").update({ status: "meeting" }).eq("agency_id", ag).eq("id", client.id);
  await stopFollowUps(ag, client.id, "They have a meeting coming up");

  let message = previous || booked ? "Meeting saved." : "Meeting saved as a draft.";
  if (input.send) {
    try {
      const settings = await getSettings(ag);
      const kind = previous && previous.invited_at && previous.status !== "cancelled" ? "update" : "invite";
      if (meeting.status === "draft" || meeting.status === "cancelled") {
        const upd = await supabaseAdmin.from("crm_meetings").update({ status: "invited", cancelled_at: null, cancelled_by: null, confirmed_at: null, reminder_sent_at: null, hour_reminder_sent_at: null, nudge_sent_at: null }).eq("agency_id", ag).eq("id", meeting.id).select("*").single();
        if (upd.data) meeting = upd.data as CrmMeeting;
      }
      const outcome = await sendMeetingEmail({ kind, meeting, client: { name: client.name, email: client.email! }, settings });
      await supabaseAdmin.from("crm_meetings").update({ invited_at: new Date().toISOString() }).eq("agency_id", ag).eq("id", meeting.id);
      message = describeOutcome(outcome, kind === "update" ? "Update" : "Invite");
    } catch (e) {
      console.error("crm invite failed", e);
      refresh(client.id);
      return { ok: false, error: `Saved, but the email didn't send: ${e instanceof Error ? e.message : "unknown error"}` };
    }
  }
  refresh(client.id);
  return { ok: true, id: meeting.id, message };
}

export async function cancelMeeting(id: string, notify: boolean): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const { data } = await supabaseAdmin.from("crm_meetings").select("*, client:crm_clients(name, company, email)").eq("agency_id", ag).eq("id", id).maybeSingle();
  if (!data) return { ok: false, error: "That meeting is gone." };
  const m = data as CrmMeeting & { client: { name: string; email: string | null } };
  const { data: updated, error } = await supabaseAdmin
    .from("crm_meetings")
    .update({ status: "cancelled", cancelled_at: new Date().toISOString(), cancelled_by: "staff", sequence: m.sequence + 1 }).eq("agency_id", ag)
    .eq("id", id)
    .select("*")
    .single();
  if (error) return { ok: false, error: "Couldn't cancel that meeting." };
  if (m.zoom_meeting_id && zoomReady()) await deleteZoomMeeting(m.zoom_meeting_id).catch(() => {});
  let message = "Meeting cancelled.";
  if (notify && m.invited_at && m.client.email) {
    try {
      const outcome = await sendMeetingEmail({ kind: "cancel", meeting: updated as CrmMeeting, client: { name: m.client.name, email: m.client.email }, settings: await getSettings(ag) });
      message = `Meeting cancelled. ${describeOutcome(outcome, "Cancellation")}`;
    } catch (e) {
      message = `Meeting cancelled, but the email didn't send: ${e instanceof Error ? e.message : "unknown error"}`;
    }
  }
  refresh(m.client_id);
  return { ok: true, message };
}

export async function deleteMeeting(id: string): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const { data } = await supabaseAdmin.from("crm_meetings").delete().eq("agency_id", ag).eq("id", id).select("client_id, zoom_meeting_id").maybeSingle();
  if (data?.zoom_meeting_id && zoomReady()) await deleteZoomMeeting(data.zoom_meeting_id).catch(() => {});
  refresh(data?.client_id);
  return { ok: true };
}

// ---------- Outcomes ----------

/**
 * What happened at a meeting, once it has started. A no-show emails the client a link to pick another
 * time and makes a "Call" task for today; a meeting they showed up to makes a task for the next step
 * (and, after "Follow up", optional check-in tasks; those are never emailed automatically).
 */
export async function markOutcome(input: { meetingId: string; outcome: string; nextStep?: string; checkIns?: number[] }): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const who = ctx.member.email;
  if (!(MEETING_OUTCOMES as readonly string[]).includes(input.outcome)) return { ok: false, error: "Pick what happened." };
  const outcome = input.outcome as MeetingOutcome;
  const nextStep = input.nextStep && input.nextStep in NEXT_STEPS ? (input.nextStep as NextStep) : null;
  if (outcome === "showed" && !nextStep) return { ok: false, error: "Pick the next step." };

  const { data } = await supabaseAdmin.from("crm_meetings").select("*, client:crm_clients(id, name, company, email, status)").eq("agency_id", ag).eq("id", input.meetingId).maybeSingle();
  if (!data) return { ok: false, error: "That meeting is gone." };
  const m = data as CrmMeeting & { client: { id: string; name: string | null; company: string | null; email: string | null; status: ClientStatus } };
  if (m.status === "cancelled") return { ok: false, error: "That meeting was cancelled." };
  if (Date.parse(m.starts_at) > Date.now()) return { ok: false, error: "That meeting hasn't started yet." };

  const { error } = await supabaseAdmin.from("crm_meetings").update({ outcome, outcome_at: new Date().toISOString() }).eq("agency_id", ag).eq("id", m.id);
  if (error) return { ok: false, error: "Couldn't save that." };

  const settings = await getSettings(ag);
  const today = dayIn(settings.timezone, Date.now());
  const label = clientLabel(m.client);
  const tasks: { title: string; due_on: string }[] = [];
  let message = "Saved.";

  if (outcome === "no_show") {
    tasks.push({ title: `Call ${label}`, due_on: today });
    if (m.client.email && !m.rebook_sent_at) {
      try {
        const outcomeEmail = await sendMeetingEmail({ kind: "rebook", meeting: m, client: { name: m.client.name, email: m.client.email }, settings });
        await supabaseAdmin.from("crm_meetings").update({ rebook_sent_at: new Date().toISOString() }).eq("agency_id", ag).eq("id", m.id);
        message = `Marked as a no-show. ${describeOutcome(outcomeEmail, "Rebook email")} A "Call" task is on today's list.`;
      } catch (e) {
        message = `Marked as a no-show, but the rebook email didn't send: ${e instanceof Error ? e.message : "unknown error"}`;
      }
    } else message = `Marked as a no-show. ${m.client.email ? "" : "They have no email, so no rebook email went out. "}A "Call" task is on today's list.`;
  } else if (outcome === "showed" && nextStep) {
    if (nextStep === "proposal") tasks.push({ title: `Send proposal to ${label}`, due_on: today });
    if (nextStep === "follow_up") {
      tasks.push({ title: `Follow up with ${label}`, due_on: dayIn(settings.timezone, Date.now(), 1) });
      for (const d of [...new Set(input.checkIns ?? [])].filter((d) => [2, 5, 10].includes(d))) tasks.push({ title: `Check in with ${label}`, due_on: dayIn(settings.timezone, Date.now(), d) });
    }
    if (nextStep === "won") tasks.push({ title: `Kick off with ${label}`, due_on: today });
    if (nextStep === "lost") tasks.push({ title: `Note why ${label} said no`, due_on: today });
    const status: ClientStatus | null = nextStep === "won" ? "client" : nextStep === "lost" ? "lost" : null;
    if (status && status !== m.client.status) await supabaseAdmin.from("crm_clients").update({ status, updated_at: new Date().toISOString() }).eq("agency_id", ag).eq("id", m.client.id);
    message = `Saved. ${tasks.length === 1 ? "A task was" : `${tasks.length} tasks were`} added.`;
  } else if (outcome === "rescheduled") {
    message = "Marked as rescheduled. Schedule the new time from the client's page.";
  }

  if (tasks.length) await supabaseAdmin.from("crm_tasks").insert(tasks.map((t) => ({ ...t, agency_id: ag, client_id: m.client.id, meeting_id: m.id, created_by: who })));
  refresh(m.client.id);
  return { ok: true, message };
}

// ---------- Tasks ----------

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function addTask(input: { clientId: string; title: string; dueOn: string; meetingId?: string | null }): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const who = ctx.member.email;
  if (!isUuid(input.clientId)) return { ok: false, error: "Pick a client." };
  const title = clean(input.title);
  if (!title) return { ok: false, error: "Say what needs doing." };
  if (!DAY.test(input.dueOn) || !DateTime.fromISO(input.dueOn).isValid) return { ok: false, error: "Pick a due date." };
  const { error } = await supabaseAdmin.from("crm_tasks").insert({ agency_id: ag, client_id: input.clientId, title, due_on: input.dueOn, meeting_id: input.meetingId && isUuid(input.meetingId) ? input.meetingId : null, created_by: who });
  if (error) return { ok: false, error: "Couldn't add that task." };
  refresh(input.clientId);
  return { ok: true };
}

export async function setTaskDone(id: string, done: boolean): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const { data, error } = await supabaseAdmin.from("crm_tasks").update({ done_at: done ? new Date().toISOString() : null }).eq("agency_id", ag).eq("id", id).select("client_id").maybeSingle();
  if (error || !data) return { ok: false, error: "Couldn't update that task." };
  refresh(data.client_id);
  return { ok: true };
}

export async function deleteTask(id: string): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const { data } = await supabaseAdmin.from("crm_tasks").delete().eq("agency_id", ag).eq("id", id).select("client_id").maybeSingle();
  refresh(data?.client_id);
  return { ok: true };
}

// ---------- Settings ----------

export async function saveSettings(input: { meetingUrl?: string; meetingDetails?: string; fromName: string; replyTo?: string; timezone: string; defaultMinutes: number }): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const fromName = clean(input.fromName, 80);
  if (!fromName) return { ok: false, error: "Add the name invites go out under." };
  const replyTo = clean(input.replyTo)?.toLowerCase() ?? null;
  if (replyTo && !EMAIL.test(replyTo)) return { ok: false, error: "That reply-to email doesn't look right." };
  if (!IANAZone.isValidZone(input.timezone)) return { ok: false, error: "Pick a timezone." };
  let meetingUrl = clean(input.meetingUrl, 1000);
  if (meetingUrl && !/^https?:\/\//i.test(meetingUrl)) meetingUrl = `https://${meetingUrl}`;
  const minutes = Math.round(Number(input.defaultMinutes));
  if (!(minutes >= 5 && minutes <= 480)) return { ok: false, error: "Default length must be 5 minutes to 8 hours." };
  const { error } = await supabaseAdmin.from("crm_settings").upsert({
    agency_id: ag,
    meeting_url: meetingUrl,
    meeting_details: clean(input.meetingDetails, 2000),
    from_name: fromName,
    reply_to: replyTo,
    timezone: input.timezone,
    default_minutes: minutes,
    updated_at: new Date().toISOString(),
  });
  if (error) return { ok: false, error: "Couldn't save the settings." };
  refresh();
  return { ok: true, message: "Saved." };
}
