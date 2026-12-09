import { requireSetUpAgent } from "@/lib/auth";
import { getCampaignTree } from "@/lib/accounts/campaigns";
import { words } from "@/lib/verticals";
import { PageHeader } from "@/components/dashboard/ui";
import { CampaignTree } from "@/components/admin/accounts/CampaignTree";

const DAYS = 7;

// Every ad we run for the client, with its creative, copy and results. Read only: our team runs the account.
export default async function AdsPage() {
  const agent = await requireSetUpAgent();
  const campaigns = await getCampaignTree(agent, DAYS);
  return (
    <>
      <PageHeader title="Your ads" description="What's running on Facebook and Instagram, and how each ad is doing." />
      <CampaignTree agentId={agent.id} campaigns={campaigns} booking={words(agent).Bookings} days={DAYS} readOnly />
    </>
  );
}
