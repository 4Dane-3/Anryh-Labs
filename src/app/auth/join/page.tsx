import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GlassBackdrop } from "@/components/glass/GlassBackdrop";
import { Button } from "@/components/dashboard/ui";
import { safeNext } from "@/lib/safe-next";
import { JOIN_TYPES, type JoinType } from "@/lib/crm/team-invite-email";
import { joinWithLink } from "./actions";

export const metadata: Metadata = {
  title: "Sign in · CRM",
  robots: { index: false, follow: false },
};

// Where a team invite's link lands (lib/crm/team.ts). Opening the page uses nothing up; pressing the button
// signs them in (actions.ts), so a mail scanner opening the link first doesn't break it.
export default async function JoinPage({ searchParams }: { searchParams: Promise<{ token_hash?: string; type?: string; next?: string }> }) {
  const { token_hash, type, next } = await searchParams;
  const to = safeNext(next) ?? "/crm";
  if (!token_hash || !JOIN_TYPES.includes(type as JoinType)) redirect(`/login?next=${encodeURIComponent(to)}`);

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-ink px-4 text-fg [color-scheme:dark]">
      <GlassBackdrop tone="dim" />
      <div className="relative w-full max-w-sm">
        <div className="mb-8">
          <div className="mb-6 flex size-9 items-center justify-center rounded-lg bg-brand text-sm font-bold text-brand-fg">A</div>
          <h1 className="text-xl font-semibold tracking-tight">You&apos;re invited to the CRM</h1>
          <p className="mt-1 text-sm text-fg-muted">Press the button to sign in. No password needed.</p>
        </div>
        <form action={joinWithLink}>
          <input type="hidden" name="token_hash" value={token_hash} />
          <input type="hidden" name="type" value={type} />
          <input type="hidden" name="next" value={to} />
          <Button type="submit" variant="primary" className="w-full">
            Sign in
          </Button>
        </form>
      </div>
    </div>
  );
}
