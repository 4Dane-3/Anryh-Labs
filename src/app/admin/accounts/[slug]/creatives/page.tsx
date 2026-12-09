import { accountForStaff } from "@/lib/accounts/staff";
import { getCreativeLibrary } from "@/lib/accounts/creatives";
import { CreativesManager } from "@/components/dashboard/CreativesManager";

// Every photo and video on the account, uploaded or made by Migz, with previews and 14-day results. Uploads
// and deletes here run as the client (see control.tsx), so files land in their library.
export default async function AccountCreatives({ params }: { params: Promise<{ slug: string }> }) {
  const agent = await accountForStaff((await params).slug);
  const { creatives, generating } = await getCreativeLibrary(agent);
  return <CreativesManager creatives={creatives} generating={generating} />;
}
