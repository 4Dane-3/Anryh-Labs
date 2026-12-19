import { PageHead } from "@/components/admin/AdminShell";
import { NeedsMigration } from "@/components/admin/crm/NeedsMigration";
import { ContentView } from "@/components/crm/content/ContentView";
import { requireTab } from "@/lib/crm/agency";
import { CONTENT_MIGRATION, getContentPage } from "@/lib/content/data";
import { CRM_PAGE } from "@/lib/crm/page-frame";

export const dynamic = "force-dynamic";
export const metadata = { title: "Content · CRM" };
// Learning a style and planning an edit run after the button press answers
export const maxDuration = 300;

export default async function ContentPage() {
  const ctx = await requireTab("content");
  const data = await getContentPage(ctx.agency.id, ctx.agency.is_home);
  return (
    <div className={`${CRM_PAGE} space-y-6`}>
      <PageHead eyebrow="CRM" title="Content" description="Add your clips in order, pick a style, and get one video back, edited and ready to post." />
      {data.ready ? <ContentView {...data} staff={ctx.staff} canManage={ctx.canManage} /> : <NeedsMigration file={CONTENT_MIGRATION} />}
    </div>
  );
}
