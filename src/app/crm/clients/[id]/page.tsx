import { notFound } from "next/navigation";
import { getClientDetail, getClientFollowUp, getFollowUpCopy, getInfoEmailSettings } from "@/lib/crm/data";
import { appUrl } from "@/lib/crm/email";
import { zoomReady } from "@/lib/crm/zoom";
import { ClientDetail } from "@/components/admin/crm/ClientDetail";
import { requireCrm } from "@/lib/crm/agency";
import { INFO_CONTACT_EMAIL } from "@/lib/crm/info-email";
import { getAgencyVoice } from "@/lib/crm/voice";
import { callingReady, getClientCalls } from "@/lib/crm/calls";

export const dynamic = "force-dynamic";

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { agency, member, visiting } = await requireCrm();
  const ag = agency.id;
  const [detail, follow, copy, info, voice, calls] = await Promise.all([getClientDetail(ag, id), getClientFollowUp(ag, id), getFollowUpCopy(ag), getInfoEmailSettings(ag), getAgencyVoice(ag), getClientCalls(ag, id)]);
  if (!detail) notFound();
  // Calling is Anryh Labs' own for now (our caller ID), and not while staff are visiting another agency
  const calling = { enabled: callingReady() && agency.is_home && !visiting, ready: calls.ready, calls: calls.calls };
  return (
    <div className="mx-auto w-full max-w-7xl px-4 pb-16 pt-6 sm:px-8">
      <ClientDetail {...detail} followUp={follow.followUp} followUpEmails={follow.emails} followUpCopy={{ ...copy, home: agency.is_home }} infoCopy={{ ...info, home: agency.is_home, contact: agency.is_home ? INFO_CONTACT_EMAIL : detail.settings.reply_to?.trim() || member.email }} voice={{ home: agency.is_home, connected: voice.connected, phoneNumber: voice.phoneNumber ?? null }} zoom={zoomReady() && agency.is_home} appUrl={appUrl()} calling={calling} />
    </div>
  );
}
