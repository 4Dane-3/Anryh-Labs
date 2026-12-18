import { redirect } from "next/navigation";
import { needsSetup, requireCrm } from "@/lib/crm/agency";
import { firstTab } from "@/lib/crm/access";
import { EmptyState } from "@/components/dashboard/ui";

export default async function CrmHome() {
  const ctx = await requireCrm({ setup: true });
  if (needsSetup(ctx)) redirect("/crm/setup");
  const to = ctx.access.clients || ctx.access.calendar ? "/crm/dashboard" : firstTab(ctx.access);
  if (to) redirect(to);
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-16 sm:px-8">
      <EmptyState title="No access yet">Your access to {ctx.agency.name}&apos;s CRM is switched off. Ask the agency&apos;s owner to turn on what you need.</EmptyState>
    </div>
  );
}
