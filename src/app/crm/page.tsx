import { redirect } from "next/navigation";
import { needsSetup, requireCrm } from "@/lib/crm/agency";

export default async function CrmHome() {
  redirect(needsSetup(await requireCrm({ setup: true })) ? "/crm/setup" : "/crm/clients");
}
