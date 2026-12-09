// The dashboard actions staff run on a client's behalf from the console. The same table is used on the
// client (each entry is a server action reference) and on the server (src/app/admin/accounts/actions.ts),
// so a console button calls exactly the action the dashboard calls, run as that client.
import {
  chooseMigzMode,
  confirmCreativeUpload,
  createCreativeUpload,
  decideMigzAction,
  deleteCreative,
  launchCampaign,
  previewCampaign,
  runMigzNow,
  saveBatchPlan,
  setAdsPaused,
  setBatchRenew,
  setCreativeMode,
  setMigzMode,
  startBatch,
} from "@/app/dashboard/actions";

export const CONTROL_ACTIONS = {
  chooseMigzMode,
  confirmCreativeUpload,
  createCreativeUpload,
  decideMigzAction,
  deleteCreative,
  launchCampaign,
  previewCampaign,
  runMigzNow,
  saveBatchPlan,
  setAdsPaused,
  setBatchRenew,
  setCreativeMode,
  setMigzMode,
  startBatch,
};

export type ControlAction = keyof typeof CONTROL_ACTIONS;
export type ControlArgs<N extends ControlAction> = Parameters<(typeof CONTROL_ACTIONS)[N]>;
export type ControlResult<N extends ControlAction> = Awaited<ReturnType<(typeof CONTROL_ACTIONS)[N]>>;
