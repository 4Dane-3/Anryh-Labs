import { requireAgent } from "@/lib/auth";
import { integrations } from "@/lib/integrations";
import { NotConnected, PageHeader } from "@/components/dashboard/ui";
import { CreativesManager } from "@/components/dashboard/CreativesManager";
import { getCreativeLibrary } from "@/lib/accounts/creatives";
import { VideoApprovals } from "@/components/dashboard/VideoApprovals";

export default async function CreativesPage() {
  const agent = await requireAgent();

  const { creatives, generating, waiting } = await getCreativeLibrary(agent);
  return (
    <>
      <PageHeader
        title="Creatives"
        description="Photos and videos Migz AI uses in your ads. Clips of you talking to the camera usually perform best."
      />
      {!integrations.meta && (
        <div className="mb-6">
          <NotConnected service="Meta">Upload now. Migz adds your files to your campaigns once your ad account is linked.</NotConnected>
        </div>
      )}
      <VideoApprovals on={!!agent.video_approval} waiting={waiting} reviewUrl={agent.video_review_token ? `/review/${agent.video_review_token}` : null} smsPhone={agent.sms_phone ?? ""} smsOn={!!agent.sms_opt_in_at} />
      <CreativesManager creatives={creatives} generating={generating} />
    </>
  );
}
