import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { Agent } from "@/lib/booking/data";

// Staff run a client's account from the console (/admin/accounts/[slug]) with the same actions the
// dashboard uses. While a staff action runs, requireAgent()/getCurrentAgent() return the client's account
// instead of the signed-in user's, so every existing action works unchanged and is scoped to that one call.
const store = new AsyncLocalStorage<{ agent: Agent }>();

/** Runs `work` as `agent`. Only call after checking the caller is staff (see src/app/admin/accounts/actions.ts). */
export function runAsAgent<T>(agent: Agent, work: () => Promise<T>): Promise<T> {
  return store.run({ agent }, work);
}

/** The account a staff action is running as, if any. */
export const actingAgent = (): Agent | null => store.getStore()?.agent ?? null;

/** True while a staff action is running: the dashboard's control actions only run then. */
export const staffActing = () => !!store.getStore();
