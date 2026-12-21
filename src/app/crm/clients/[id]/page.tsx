import { notFound } from "next/navigation";
import { getClientDetail, getClientFollowUp, getFollowUpCopy, getInfoEmailSettings } from "@/lib/crm/data";
import { appUrl } from "@/lib/crm/email";
import { zoomReady } from "@/lib/crm/zoom";
import { roomReady } from "@/lib/room/server";
import { ClientDetail } from "@/components/admin/crm/ClientDetail";
import { requireTab } from "@/lib/crm/agency";
import { voiceConfiguredFor } from "@/lib/voice/elevenlabs";
import { INFO_CONTACT_EMAIL } from "@/lib/crm/info-email";
import { getAgencyVoice } from "@/lib/crm/voice";
import { getClientCalls } from "@/lib/crm/calls";
import { aiKeys } from "@/lib/content/data";
import { callingForAgency } from "@/lib/crm/calling";
import { CRM_PAGE } from "@/lib/crm/page-frame";

export const dynamic = "force-dynamic";

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { agency, member, visiting, canManage, access } = await requireTab("clients");
  const ag = agency.id;
  const [detail, follow, copy, info, voice, calls] = await Promise.all([getClientDetail(ag, id), getClientFollowUp(ag, id), getFollowUpCopy(ag), getInfoEmailSettings(ag), getAgencyVoice(ag), getClientCalls(ag, id)]);
  if (!detail) notFound();
  // Calls go out on the agency's own Twilio number (Anryh Labs: ours), and not while staff visit another agency.
  // Owners of an agency that hasn't connected Twilio get a link to the setup guide instead.
  const connected = !!(await callingForAgency(agency.id));
  const enabled = !visiting && connected && access.calls;
  const keys = enabled ? await aiKeys(ag, agency.is_home) : null;
  const calling = { enabled, coach: !!keys?.eleven && !!keys.claude, ready: calls.ready, calls: calls.calls, setup: !connected && canManage };
  return (
    <div className={CRM_PAGE}>
      <ClientDetail {...detail} followUp={follow.followUp} followUpEmails={follow.emails} followUpCopy={{ ...copy, home: agency.is_home }} infoCopy={{ ...info, home: agency.is_home, contact: agency.is_home ? INFO_CONTACT_EMAIL : detail.settings.reply_to?.trim() || member.email }} voice={{ home: agency.is_home, connected: agency.is_home ? voiceConfiguredFor("hair_clinic") : voice.connected, phoneNumber: agency.is_home ? null : (voice.phoneNumber ?? null) }} zoom={zoomReady() && agency.is_home} room={roomReady() && agency.is_home} appUrl={appUrl()} calling={calling} can={{ delete: access.delete_clients, emails: access.emails, calls: access.calls }} />
    </div>
  );
}
