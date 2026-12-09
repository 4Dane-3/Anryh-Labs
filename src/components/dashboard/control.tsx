"use client";

import { createContext, useCallback, useContext } from "react";
import { CONTROL_ACTIONS, type ControlAction, type ControlArgs, type ControlResult } from "@/app/admin/accounts/registry";
import { staffAct } from "@/app/admin/accounts/actions";

// The dashboard's control components (Migz panel, creatives, proposals, campaign start) run in two places:
// on the client's own dashboard, and inside the staff console for that client. Inside the console this
// provider names the account, and useControl() sends each action through staffAct as that client.
const StaffAccount = createContext<string | null>(null);

export function StaffAccountProvider({ agentId, children }: { agentId: string; children: React.ReactNode }) {
  return <StaffAccount.Provider value={agentId}>{children}</StaffAccount.Provider>;
}

/** True inside the staff console. */
export const useStaffAccount = () => useContext(StaffAccount);

/** Calls a dashboard control action: directly on the dashboard, as the client inside the staff console. */
export function useControl() {
  const agentId = useContext(StaffAccount);
  return useCallback(
    <N extends ControlAction>(name: N, ...args: ControlArgs<N>): Promise<ControlResult<N>> => {
      if (agentId) return staffAct(agentId, name, ...args);
      const action = CONTROL_ACTIONS[name] as (...a: ControlArgs<N>) => Promise<ControlResult<N>>;
      return action(...args);
    },
    [agentId],
  );
}
