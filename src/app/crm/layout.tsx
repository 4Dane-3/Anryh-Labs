import type { Metadata } from "next";
import { AdminTopBar } from "@/components/admin/AdminShell";
import { AgencyViewBanner, CrmTopBar, VisitingBanner } from "@/components/crm/CrmShell";
import { NeedsMigration } from "@/components/admin/crm/NeedsMigration";
import { GlassBackdrop } from "@/components/glass/GlassBackdrop";
import { Dialogs } from "@/components/crm/Dialogs";
import { WorldClock } from "@/components/crm/WorldClock";
import { CrmNotReady, requireCrm } from "@/lib/crm/agency";
import { TABS } from "@/lib/crm/access";
import { isAnryhAdmin } from "@/lib/auth";
import { leaveAgency, setAgencyView } from "@/app/admin/agencies/actions";

export const maxDuration = 60;

export const metadata: Metadata = {
  title: "CRM",
  robots: { index: false, follow: false },
};

// The CRM, for any agency's members (crm_members) and Anryh Labs staff. Staff keep the admin's top bar;
// members get the CRM's own. Same frosted glass as the admin.
export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  let ctx;
  try {
    ctx = await requireCrm({ setup: true });
  } catch (e) {
    // Before the agencies migration, staff see what to run; anyone else can't be in yet
    if (e instanceof CrmNotReady && (await isAnryhAdmin())) {
      return (
        <Shell top={<AdminTopBar />}>
          <div className="mx-auto max-w-3xl px-4 pt-10 sm:px-8">
            <NeedsMigration file="20261226000000_crm_agencies.sql" />
          </div>
        </Shell>
      );
    }
    throw e;
  }
  return (
    <Shell top={ctx.staff && !ctx.agencyView ? <AdminTopBar agencyView={setAgencyView} omni={ctx.omni} /> : <CrmTopBar agencyName={ctx.agency.name} me={{ name: ctx.member.name, email: ctx.member.email, avatar: ctx.member.avatar_url ?? null }} tabs={[...(ctx.access.clients || ctx.access.calendar ? ["/crm/dashboard"] : []), ...TABS.filter((t) => ctx.access[t.perm]).map((t) => t.href)]} />}>
      {ctx.agencyView ? (
        <AgencyViewBanner agencyName={ctx.agency.name} visiting={ctx.visiting} back={setAgencyView} />
      ) : (
        ctx.visiting && <VisitingBanner agencyName={ctx.agency.name} leave={leaveAgency} />
      )}
      {children}
    </Shell>
  );
}

function Shell({ top, children }: { top: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="admin-theme relative min-h-screen bg-ink text-fg antialiased [color-scheme:dark]">
      <GlassBackdrop tone="admin" />
      {top}
      <main className="relative">{children}</main>
      <WorldClock />
      <Dialogs />
    </div>
  );
}
