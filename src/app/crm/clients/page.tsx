import { PageHead } from "@/components/admin/AdminShell";
import { getAttentionMeetings, getClientsPage, getDueTasks, getFollowUpCopy, getInfoEmailSettings } from "@/lib/crm/data";
import { ClientsView } from "@/components/admin/crm/ClientsView";
import { NeedsMigration } from "@/components/admin/crm/NeedsMigration";
import { DueToday } from "@/components/admin/crm/Tasks";
import { requireTab } from "@/lib/crm/agency";
import { INFO_CONTACT_EMAIL } from "@/lib/crm/info-email";
import { CRM_PAGE } from "@/lib/crm/page-frame";

export const dynamic = "force-dynamic";
export const metadata = { title: "Clients · CRM" };

export default async function ClientsPage() {
  const { agency, member, access } = await requireTab("clients");
  const ag = agency.id;
  const { ready, clients, columns, settings } = await getClientsPage(ag);
  const [tasks, attention, copy, info] = ready ? await Promise.all([getDueTasks(ag, settings.timezone), getAttentionMeetings(ag, settings.timezone), getFollowUpCopy(ag), getInfoEmailSettings(ag)]) : [[], [], null, null];
  return (
    <div className={`${CRM_PAGE} space-y-6`}>
      <PageHead eyebrow="Sales" title="Clients" description={<>Everyone you&apos;re working with or talking to. Add your own columns, keep notes, and schedule meetings they confirm by email.</>} />
      {ready && <DueToday tasks={tasks} meetings={attention} timezone={settings.timezone} />}
      {ready ? <ClientsView clients={clients} columns={columns} settings={settings} followUpCopy={{ ...copy!, home: agency.is_home }} infoCopy={{ ...info!, home: agency.is_home, contact: agency.is_home ? INFO_CONTACT_EMAIL : settings.reply_to?.trim() || member.email }} can={{ delete: access.delete_clients, importExport: access.import_export, emails: access.emails }} /> : <NeedsMigration />}
    </div>
  );
}
