import { PageHead } from "@/components/admin/AdminShell";
import { AskView } from "@/components/crm/ask/AskView";
import { aiKeys } from "@/lib/content/data";
import { requireTab } from "@/lib/crm/agency";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ask Migz · CRM" };
// A card can touch up to 200 records, one after another
export const maxDuration = 120;

export default async function AskPage() {
  const ctx = await requireTab("clients");
  const keys = await aiKeys(ctx.agency.id, ctx.agency.is_home);
  return (
    // The height of the screen (less the top bar on phones), so the box to type in stays put while the chat scrolls
    <div className="flex h-[calc(100dvh-7rem)] min-h-[26rem] w-full flex-col gap-4 px-4 pb-16 pt-4 sm:px-6 lg:h-dvh lg:px-8 lg:pt-8">
      <PageHead eyebrow="CRM" title="Ask Migz" description="Ask about your clients, or say what to change. Migz shows you every change first, and nothing happens until you press the button." />
      <AskView chatKey={`${ctx.agency.id}:${ctx.member.id}`} canAsk={!!keys.createMessage} canSpeak={!!keys.eleven} home={ctx.agency.is_home} keysHref={ctx.access.content ? "/crm/content" : null} />
    </div>
  );
}
