import { redirect } from "next/navigation";
import { agencySetupPending, needsSetup, requireCrm } from "@/lib/crm/agency";
import { CLAUDE_SETUP_PROMPT, setupChecklist } from "@/lib/crm/setup";
import { getAgencyVoice } from "@/lib/crm/voice";
import { slackInvite } from "@/lib/crm/slack";
import { listMembers } from "@/lib/crm/team";
import { getFollowUpCopy, getInfoEmailSettings, getSettings } from "@/lib/crm/data";
import { SetupView } from "@/components/crm/SetupView";

export const dynamic = "force-dynamic";
export const metadata = { title: "Set up · CRM" };

// A new agency's first stop: the steps its owner finishes before the rest of the CRM opens (requireCrm sends
// everyone here until then). Members add their name and wait for the owner. Staff can open it to help.
export default async function CrmSetupPage() {
  const ctx = await requireCrm({ setup: true });
  if (!ctx.staff && !needsSetup(ctx)) redirect("/crm/clients");
  if (ctx.staff && !agencySetupPending(ctx.agency)) redirect("/crm/settings");
  const ag = ctx.agency.id;
  const [{ items, calling, email, ready }, voice, members, info, followUpCopy, settings] = await Promise.all([setupChecklist(ctx), getAgencyVoice(ag), listMembers(ag), getInfoEmailSettings(ag), getFollowUpCopy(ag), getSettings(ag)]);
  const owners = members.filter((m) => m.role === "owner" && m.id !== ctx.member.id).map((m) => m.name?.trim() || m.email);
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-16 pt-6 sm:px-8">
      <SetupView
        agency={{ name: ctx.agency.name, nameSet: ctx.agency.name_set !== false, pending: agencySetupPending(ctx.agency) }}
        me={{ email: ctx.member.email, name: ctx.member.name ?? "", slack: ctx.member.slack_user_id ?? "" }}
        canManage={ctx.canManage}
        visiting={ctx.visiting}
        owners={owners}
        items={items}
        ready={ready}
        calling={calling}
        email={email}
        infoCopy={{ ...info, home: false, contact: email.replyTo || settings.reply_to?.trim() || ctx.member.email }}
        followUpCopy={{ ...followUpCopy, home: false }}
        hasVoiceKey={voice.connected}
        slackInvite={ctx.visiting ? null : slackInvite()}
        prompt={CLAUDE_SETUP_PROMPT}
      />
    </div>
  );
}
