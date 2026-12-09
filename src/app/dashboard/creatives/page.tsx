import { requireAgent } from "@/lib/auth";
import { integrations } from "@/lib/integrations";
import { NotConnected, PageHeader } from "@/components/dashboard/ui";
import { CreativesManager } from "@/components/dashboard/CreativesManager";
import { getCreativeLibrary } from "@/lib/accounts/creatives";

export default async function CreativesPage() {
  const agent = await requireAgent();

  const { creatives, generating } = await getCreativeLibrary(agent);
  return (
    <>
      <PageHeader
        title="Creatives"
        description="Every photo and video in your ads, with how each one is doing. Clips of you talking to the camera usually perform best, so send us more anytime."
      />
      {!integrations.meta && (
        <div className="mb-6">
          <NotConnected service="Meta">Upload now. Migz adds your files to your campaigns once your ad account is linked.</NotConnected>
        </div>
      )}
      <CreativesManager creatives={creatives} generating={generating} />
    </>
  );
}
