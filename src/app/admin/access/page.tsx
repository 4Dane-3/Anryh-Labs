import { notFound } from "next/navigation";
import { PageHead } from "@/components/admin/AdminShell";
import { Badge, Panel, PanelHeader } from "@/components/dashboard/ui";
import { AccessEditor, AccessLine } from "@/components/crm/AccessEditor";
import { PersonAvatar } from "@/components/crm/PersonAvatar";
import { getCrm } from "@/lib/crm/agency";
import { actorOf, everyoneByAgency } from "@/lib/crm/access-view";
import { OMNI_TITLE } from "@/lib/crm/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "Access · Admin" };

// The Uni-Dimensional Omni-Lord's view of everyone in every agency's CRM: what each person can open and do,
// and which owners may set their own team's access. No one else sees this page.
export default async function AccessPage() {
  const ctx = await getCrm();
  if (!ctx?.omni) notFound();
  const agencies = await everyoneByAgency(actorOf(ctx));
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 pb-16 pt-6 sm:px-8">
      <PageHead eyebrow={OMNI_TITLE} title="Access" description={<>Everyone in every agency&apos;s CRM: which tabs they open and what they can do. Owners set their own members&apos; access unless you take that away.</>} />
      {agencies.map((a) => (
        <Panel key={a.id}>
          <PanelHeader title={a.name} description={a.home ? "Your agency. Staff live here too." : `${a.members.length} ${a.members.length === 1 ? "person" : "people"}`} />
          <ul className="divide-y divide-white/10">
            {a.members.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <PersonAvatar name={m.name} email={m.email} src={m.avatar} className="size-9" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{m.name || <span className="text-fg-muted">No name yet</span>}</p>
                  <p className="truncate text-[12px] text-fg-muted">{m.email}</p>
                  <AccessLine m={m} />
                </div>
                {!m.joined && <Badge tone="neutral">Invited</Badge>}
                {!m.omni && <span className="text-[12px] text-fg-faint">{m.role === "owner" ? (m.setsAccess ? "Owner · sets access" : "Owner") : "Member"}</span>}
                <AccessEditor m={m} />
              </li>
            ))}
            {!a.members.length && <li className="px-5 py-4 text-[13px] text-fg-faint">No one yet.</li>}
          </ul>
        </Panel>
      ))}
    </div>
  );
}
