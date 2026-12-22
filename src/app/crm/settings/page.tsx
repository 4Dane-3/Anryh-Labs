import { PageHead } from "@/components/admin/AdminShell";
import { CrmSettingsView } from "@/components/crm/CrmSettingsView";
import { requireTab } from "@/lib/crm/agency";
import { getSettings } from "@/lib/crm/data";
import { listMembers } from "@/lib/crm/team";
import { actorOf, memberViews } from "@/lib/crm/access-view";
import { getAgencyVoice } from "@/lib/crm/voice";
import { getCallingStatus } from "@/lib/crm/calling";
import { getScript } from "@/lib/room/script-data";
import { getPlaybook } from "@/lib/crm/playbook";
import { aiKeys } from "@/lib/content/data";
import { getEmailStatus } from "@/lib/crm/email-sending";
import { slackInvite } from "@/lib/crm/slack";
import { CRM_PAGE } from "@/lib/crm/page-frame";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings · CRM" };

export default async function CrmSettingsPage() {
  const ctx = await requireTab("settings");
  const [members, settings, voice, calling, email, playbook, keys, script] = await Promise.all([listMembers(ctx.agency.id), getSettings(ctx.agency.id), getAgencyVoice(ctx.agency.id), getCallingStatus(ctx.agency.id, ctx.agency.is_home), getEmailStatus(ctx.agency.id, ctx.agency.is_home), getPlaybook(ctx.agency.id, ctx.agency.is_home), aiKeys(ctx.agency.id, ctx.agency.is_home), getScript(ctx.agency.id, "phone")]);
  return (
    <div className={`${CRM_PAGE} space-y-6`}>
      <PageHead eyebrow="CRM" title="Settings" description={<>Your name signs the emails you send, and Migz pings you in Slack. Owners manage the agency, its team, email, calling and its voice agent.</>} />
      <CrmSettingsView
        me={{ id: ctx.member.id, email: ctx.member.email, name: ctx.member.name, slack: ctx.member.slack_user_id ?? "", avatar: ctx.member.avatar_url ?? null }}
        agency={{ name: ctx.agency.name, fromName: settings.from_name }}
        canManage={ctx.canManage}
        home={ctx.agency.is_home}
        slackInvite={ctx.agency.is_home || ctx.visiting ? null : slackInvite()}
        voice={voice}
        calling={calling}
        email={email}
        playbook={{ ...playbook, keys: !!keys.eleven && !!keys.claude }}
        script={script}
        visiting={ctx.visiting}
        members={memberViews(actorOf(ctx), members)}
        omni={ctx.omni}
      />
    </div>
  );
}
