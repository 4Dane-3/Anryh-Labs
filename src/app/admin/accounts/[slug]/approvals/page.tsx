import { accountForStaff } from "@/lib/accounts/staff";
import { getProposedActions } from "@/lib/dashboard/queries";
import { videosToReview } from "@/lib/migz/video-review";
import { ApprovalsPanel } from "@/components/dashboard/Proposals";
import { EmptyState, Panel, PanelHeader } from "@/components/dashboard/ui";
import { VideoQueue } from "@/components/admin/accounts/VideoQueue";

// Everything Migz wants to do on this account that waits for staff: proposed changes (budgets, pauses, new
// creatives) and finished videos that need a yes before they reach Meta.
export default async function AccountApprovals({ params }: { params: Promise<{ slug: string }> }) {
  const agent = await accountForStaff((await params).slug);
  const [proposals, videos] = await Promise.all([getProposedActions(agent.id), videosToReview(agent.id)]);
  return (
    <div className="space-y-3">
      <VideoQueue agentId={agent.id} videos={videos} />
      {proposals.length ? (
        <Panel>
          <ApprovalsPanel proposals={proposals} />
        </Panel>
      ) : (
        <Panel>
          <PanelHeader title="Migz's proposals" description={agent.migz_mode === "approve" ? "Migz asks first on this account: its changes wait here." : "Migz is automatic on this account, so only spend changes it flags wait here."} />
          <EmptyState title="Nothing waiting">You&apos;re caught up.</EmptyState>
        </Panel>
      )}
    </div>
  );
}
