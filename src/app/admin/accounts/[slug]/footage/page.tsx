import { accountForStaff } from "@/lib/accounts/staff";
import { FootageReview } from "@/components/admin/accounts/FootageReview";

// The client's founder footage from Film for us, by shot: mark each clip Usable or Retake, and turn a usable
// one into a founder video.
export default async function AccountFootage({ params }: { params: Promise<{ slug: string }> }) {
  const agent = await accountForStaff((await params).slug);
  return <FootageReview agentId={agent.id} />;
}
