"use server";

import { addNote, addTask, deleteClients, deleteMeeting, deleteNote, deleteTask, saveClient, setCallback, setClientField, setTaskDone } from "@/app/admin/crm/actions";
import { setFollowUpState } from "@/app/admin/crm/followup-actions";
import { getCrm, need } from "@/lib/crm/agency";
import { applyChange, type Applied } from "@/lib/crm/ask/apply";

/** The button on an Ask Migz card: the only way anything Migz gets ready happens. */
export async function applyCard(input: { change: unknown; ids: unknown }): Promise<Applied> {
  const ctx = await getCrm().catch(() => null);
  if (!ctx) return { ok: false, error: "Sign in to the CRM again." };
  const denied = need(ctx, "clients");
  if (denied) return { ok: false, error: denied };
  try {
    return await applyChange(ctx, input, { addNote, addTask, deleteClients, deleteMeeting, deleteNote, deleteTask, saveClient, setCallback, setClientField, setFollowUpState, setTaskDone });
  } catch (e) {
    console.error("ask migz card", e);
    return { ok: false, error: "Couldn't do that. Try again." };
  }
}
