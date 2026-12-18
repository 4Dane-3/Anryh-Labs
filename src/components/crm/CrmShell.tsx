"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { motion } from "framer-motion";
import { CalendarDays, Clapperboard, LayoutDashboard, LogOut, Settings, Users } from "lucide-react";
import { createSupabaseBrowser } from "@/lib/supabase-browser";
import { AnryhMark } from "@/components/brand/AnryhMark";
import { cn } from "@/lib/utils";
import { PersonAvatar } from "@/components/crm/PersonAvatar";

const NAV = [
  { href: "/crm/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/crm/clients", label: "Clients", icon: Users },
  { href: "/crm/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/crm/content", label: "Content", icon: Clapperboard },
  { href: "/crm/settings", label: "Settings", icon: Settings },
];

/** The CRM's top bar for agency members: their agency's name, its places, and Sign out. */
export function CrmTopBar({ agencyName, tabs, me }: { agencyName: string; tabs?: string[]; me?: { name: string | null; email: string; avatar: string | null } }) {
  const pathname = usePathname();
  const router = useRouter();
  async function signOut() {
    await createSupabaseBrowser().auth.signOut();
    router.replace("/login");
    router.refresh();
  }
  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-[rgb(14_24_30/0.6)] backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
        <Link href="/crm" className="flex min-w-0 items-center gap-2.5 text-[17px] font-semibold tracking-tight text-fg">
          <AnryhMark className="size-6 shrink-0 text-brand" />
          <span className="truncate">{agencyName}</span>
          <span className="rounded-full bg-brand px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-brand-fg">crm</span>
        </Link>
        <nav aria-label="CRM" className="flex items-center gap-0.5 rounded-2xl border border-white/20 bg-white/10 p-1 backdrop-blur-xl">
          {NAV.filter((n) => !tabs || tabs.includes(n.href)).map(({ href, label, icon: Icon }) => {
            const active = pathname.startsWith(href);
            return (
              <Link key={href} href={href} className={cn("relative rounded-xl px-3 py-2 text-sm transition-colors", active ? "text-fg" : "text-fg-muted hover:text-fg")}>
                {active && <motion.span layoutId="crm-top-active" className="absolute inset-0 rounded-xl bg-white/15" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
                <span className="relative inline-flex items-center gap-2">
                  <Icon className={cn("size-4", active ? "text-brand" : "text-fg-faint")} />
                  <span className="hidden sm:inline">{label}</span>
                </span>
              </Link>
            );
          })}
        </nav>
        <div className="flex items-center gap-1">
          {me && (
            <Link href="/crm/settings#you" title="Your profile" className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-brand">
              <PersonAvatar name={me.name} email={me.email} src={me.avatar} className="size-8 ring-1 ring-white/20" />
            </Link>
          )}
          <button onClick={signOut} className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] text-fg-muted hover:bg-white/10 hover:text-fg">
            Sign out <LogOut className="size-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}

/** Staff seeing the CRM as the agency's team does: what this is, and the way back to the staff view. */
export function AgencyViewBanner({ agencyName, visiting, back }: { agencyName: string; visiting: boolean; back: (on: boolean, path: string) => Promise<void> }) {
  const pathname = usePathname();
  const [pending, start] = useTransition();
  return (
    <div className="relative z-20 border-b border-brand/30 bg-brand/15 px-4 py-2 text-center text-[13px] text-fg sm:px-8">
      You&apos;re seeing <strong>{agencyName}</strong>
      {`${agencyName.endsWith("s") ? "'" : "'s"} CRM the way its team does.${visiting ? " Anything you change, they'll see." : ""} `}
      <button disabled={pending} onClick={() => start(() => back(false, pathname))} className="ml-2 font-semibold text-brand underline-offset-2 hover:underline">
        {pending ? "Switching…" : "Back to staff view"}
      </button>
    </div>
  );
}

/** Staff looking at another agency's CRM: whose it is, and the way back. */
export function VisitingBanner({ agencyName, leave }: { agencyName: string; leave: () => Promise<void> }) {
  const [pending, start] = useTransition();
  return (
    <div className="relative z-20 border-b border-brand/30 bg-brand/15 px-4 py-2 text-center text-[13px] text-fg sm:px-8">
      You&apos;re in <strong>{agencyName}</strong>&apos;s CRM. Anything you change, they&apos;ll see.{" "}
      <button disabled={pending} onClick={() => start(() => leave())} className="ml-2 font-semibold text-brand underline-offset-2 hover:underline">
        {pending ? "Going back…" : "Back to my agency"}
      </button>
    </div>
  );
}
