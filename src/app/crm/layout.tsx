import type { Metadata } from "next";
import { AdminTopBar } from "@/components/admin/AdminShell";
import { CrmFrame, VisitingBanner } from "@/components/crm/CrmShell";
import { getAgencyVoice } from "@/lib/crm/voice";
import { voiceConfiguredFor } from "@/lib/voice/elevenlabs";
import type { DemoVoice } from "@/components/admin/crm/DemoCallDialog";
import { NeedsMigration } from "@/components/admin/crm/NeedsMigration";
import { GlassBackdrop } from "@/components/glass/GlassBackdrop";
import { Dialogs } from "@/components/crm/Dialogs";
import { WorldClock } from "@/components/crm/WorldClock";
import { CrmNotReady, requireCrm } from "@/lib/crm/agency";
import { TABS } from "@/lib/crm/access";
import { isAnryhAdmin } from "@/lib/auth";
import { leaveAgency } from "@/app/admin/agencies/actions";

export const maxDuration = 60;

export const metadata: Metadata = {
  title: "CRM",
  robots: { index: false, follow: false },
};

// The CRM, for any agency's members (crm_members) and Anryh Labs staff. Everyone gets the same CRM frame (a sidebar
// on desktop), so it's the CRM an agency sees; staff also get a way over to the Admin. Same frosted glass.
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
    <Shell>
      <CrmFrame
        agencyName={ctx.agency.name}
        me={{ name: ctx.member.name, email: ctx.member.email, avatar: ctx.member.avatar_url ?? null }}
        tabs={[...(ctx.access.clients || ctx.access.calendar ? ["/crm/dashboard"] : []), ...(ctx.access.clients ? ["/crm/ask"] : []), ...TABS.filter((t) => ctx.access[t.perm]).map((t) => t.href), ...(ctx.agency.is_home && (ctx.access.clients || ctx.access.calendar) ? ["/crm/meeting-room"] : [])]}
        admin={ctx.staff}
        omni={ctx.omni}
        demo={ctx.access.calls && !ctx.visiting ? await demoVoice(ctx.agency.id, ctx.agency.is_home) : null}
        banner={ctx.visiting && <VisitingBanner agencyName={ctx.agency.name} leave={leaveAgency} />}
      >
        {children}
      </CrmFrame>
    </Shell>
  );
}

/** The agency's demo-call agent, only when it's set up: Emma for Anryh Labs, the agency's own ElevenLabs agent otherwise. */
async function demoVoice(agencyId: string, home: boolean): Promise<DemoVoice | null> {
  if (home) return voiceConfiguredFor("hair_clinic") ? { home: true, connected: true, phoneNumber: null } : null;
  const voice = await getAgencyVoice(agencyId).catch(() => null);
  return voice?.connected ? { home: false, connected: true, phoneNumber: voice.phoneNumber ?? null } : null;
}

function Shell({ top, children }: { top?: React.ReactNode; children: React.ReactNode }) {
  // No top bar means the CRM frame (with its sidebar) is inside
  return (
    <div className="admin-theme relative min-h-screen bg-ink text-fg antialiased [color-scheme:dark]">
      <GlassBackdrop tone="admin" />
      {top}
      {top ? <main className="relative">{children}</main> : children}
      <WorldClock sidebar={!top} />
      <Dialogs />
    </div>
  );
}
