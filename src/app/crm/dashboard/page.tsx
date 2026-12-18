import { redirect } from "next/navigation";
import { requireCrm } from "@/lib/crm/agency";
import { getSettings } from "@/lib/crm/data";
import { getDashboard } from "@/lib/crm/dashboard";
import { readLayout } from "@/lib/crm/dashboard-core";
import { DashboardView } from "@/components/crm/dashboard/DashboardView";
import { CRM_PAGE } from "@/lib/crm/page-frame";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard · CRM" };

// The CRM's home: My Day and the numbers, for anyone who can open Clients or the Calendar.
export default async function CrmDashboardPage() {
  const ctx = await requireCrm();
  if (!ctx.access.clients && !ctx.access.calendar) redirect("/crm");
  const settings = await getSettings(ctx.agency.id);
  const data = await getDashboard(ctx.agency.id, settings.timezone, ctx.member.id);
  return (
    <div className={CRM_PAGE}>
      <DashboardView
        data={data}
        me={{ name: ctx.member.name, email: ctx.member.email, avatar: ctx.member.avatar_url ?? null }}
        agencyName={ctx.agency.name}
        layout={readLayout(ctx.member.dashboard)}
        can={{ clients: ctx.access.clients, calendar: ctx.access.calendar }}
      />
    </div>
  );
}
