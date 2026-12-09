import { accountForStaff } from "@/lib/accounts/staff";
import { getCampaignTree } from "@/lib/accounts/campaigns";
import { words } from "@/lib/verticals";
import { CampaignTree } from "@/components/admin/accounts/CampaignTree";

const DAYS = 7;

export default async function AccountCampaigns({ params }: { params: Promise<{ slug: string }> }) {
  const agent = await accountForStaff((await params).slug);
  const campaigns = await getCampaignTree(agent, DAYS);
  return <CampaignTree agentId={agent.id} campaigns={campaigns} booking={words(agent).Bookings} days={DAYS} />;
}
