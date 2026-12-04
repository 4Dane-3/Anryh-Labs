import { PageHead } from "@/components/admin/AdminShell";
import { CrmSettingsView } from "@/components/crm/CrmSettingsView";
import { requireCrm } from "@/lib/crm/agency";
import { getSettings } from "@/lib/crm/data";
import { listMembers } from "@/lib/crm/team";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings · CRM" };

export default async function CrmSettingsPage() {
  const ctx = await requireCrm();
  const [members, settings] = await Promise.all([listMembers(ctx.agency.id), getSettings(ctx.agency.id)]);
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 pb-16 pt-6 sm:px-8">
      <PageHead eyebrow="CRM" title="Settings" description={<>Your name signs the emails you send. Owners can rename the agency and choose who&apos;s on the team.</>} />
      <CrmSettingsView
        me={{ id: ctx.member.id, email: ctx.member.email, name: ctx.member.name }}
        agency={{ name: ctx.agency.name, fromName: settings.from_name }}
        canManage={ctx.canManage}
        visiting={ctx.visiting}
        members={members.map((m) => ({ id: m.id, email: m.email, name: m.name, role: m.role, joined: !!m.joined_at || !!m.user_id }))}
      />
    </div>
  );
}
