import { getAdminOverview } from "@/lib/admin/overview";
import { getMissedGuarantees } from "@/lib/dashboard/guarantee";
import { AdminView } from "@/components/admin/AdminView";
import { isOmniLord } from "@/lib/auth";
import { GuaranteeReviews } from "@/components/admin/GuaranteeReviews";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const [overview, missed, omni] = await Promise.all([getAdminOverview(), getMissedGuarantees().catch(() => []), isOmniLord()]);
  return (
    <>
      {missed.length > 0 && (
        <div className="mx-auto w-full max-w-7xl px-4 pt-6 sm:px-8">
          <GuaranteeReviews
            items={missed.map((g) => ({
              id: g.id,
              name: g.agents?.full_name ?? "Agent",
              slug: g.agents?.slug ?? "",
              startsOn: g.starts_on,
              endsOn: g.ends_on,
              bookings: g.bookings ?? 0,
              target: g.target,
              feeCents: g.fee_cents ?? 0,
            }))}
          />
        </div>
      )}
      <AdminView initial={overview} omni={omni} />
    </>
  );
}
