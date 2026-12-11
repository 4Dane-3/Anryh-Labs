import { PageHead } from "@/components/admin/AdminShell";
import { NeedsMigration } from "@/components/admin/crm/NeedsMigration";
import { AgenciesView, type AgencyRow } from "@/components/admin/AgenciesView";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Agencies · Admin" };

// Every agency on the CRM: who's on it, how many clients, and a way in to help. Anryh Labs is the home one.
export default async function AgenciesPage() {
  const { data: agencies, error } = await supabaseAdmin.from("crm_agencies").select("*").order("is_home", { ascending: false }).order("created_at");
  if (error) {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-6 px-4 pb-16 pt-6 sm:px-8">
        <PageHead eyebrow="Sales" title="Agencies" />
        <NeedsMigration file="20261226000000_crm_agencies.sql" />
      </div>
    );
  }
  const ids = (agencies ?? []).map((a) => a.id);
  const [{ data: members }, counts] = await Promise.all([
    supabaseAdmin.from("crm_members").select("agency_id, email, name, role, joined_at").in("agency_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]),
    Promise.all(ids.map((id) => supabaseAdmin.from("crm_clients").select("id", { count: "exact", head: true }).eq("agency_id", id).then((r) => [id, r.count ?? 0] as const))),
  ]);
  const clientCount = new Map(counts);
  const rows: AgencyRow[] = (agencies ?? []).map((a) => ({
    id: a.id,
    name: a.name,
    isHome: a.is_home,
    createdAt: a.created_at,
    settingUp: !a.is_home && a.setup_completed_at === null,
    clients: clientCount.get(a.id) ?? 0,
    members: (members ?? []).filter((m) => m.agency_id === a.id).map((m) => ({ email: m.email, name: m.name, role: m.role, joined: !!m.joined_at })),
  }));
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 pb-16 pt-6 sm:px-8">
      <PageHead eyebrow="Sales" title="Agencies" description={<>Each agency gets its own CRM: its own clients, calendar, emails and team. Add one with its owner&apos;s email; they get a sign-in link.</>} />
      <AgenciesView agencies={rows} />
    </div>
  );
}
