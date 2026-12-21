"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { motion } from "framer-motion";
import { AudioLines, CalendarDays, Clapperboard, LayoutDashboard, LogOut, MessageCircleQuestion, Settings, Shield, Users, Video } from "lucide-react";
import { OMNI_TITLE } from "@/lib/crm/access";
import { createSupabaseBrowser } from "@/lib/supabase-browser";
import { AnryhMark } from "@/components/brand/AnryhMark";
import { cn } from "@/lib/utils";
import { PersonAvatar } from "@/components/crm/PersonAvatar";
import { DemoCallDialog, type DemoVoice } from "@/components/admin/crm/DemoCallDialog";

const NAV = [
  { href: "/crm/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/crm/ask", label: "Ask Migz", icon: MessageCircleQuestion },
  { href: "/crm/clients", label: "Clients", icon: Users },
  { href: "/crm/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/crm/meeting-room", label: "Meeting Room", icon: Video },
  { href: "/crm/content", label: "Content", icon: Clapperboard },
  { href: "/crm/settings", label: "Settings", icon: Settings },
];

type Me = { name: string | null; email: string; avatar: string | null };
type FrameProps = {
  agencyName: string;
  /** The places this person can open (hrefs); all of them when left out */
  tabs?: string[];
  me: Me;
  /** Staff: a way over to the Admin */
  admin?: boolean;
  omni?: boolean;
  /** The agency's demo-call agent, when it's set up and this person may call */
  demo?: DemoVoice | null;
  banner?: React.ReactNode;
  children: React.ReactNode;
};

/**
 * The CRM's frame, the same for everyone: on desktop a sidebar on the left (the agency, its places, Demo call, and
 * you at the bottom) with the page using the rest of the screen; on phones a top bar with the places in a row.
 */
export function CrmFrame({ agencyName, tabs, me, admin = false, omni = false, demo, banner, children }: FrameProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [demoOpen, setDemoOpen] = useState(false);
  const places = NAV.filter((n) => !tabs || tabs.includes(n.href));
  async function signOut() {
    await createSupabaseBrowser().auth.signOut();
    router.replace("/login");
    router.refresh();
  }
  const brand = (
    <Link href="/crm" className="flex min-w-0 items-center gap-2.5 text-[16px] font-semibold tracking-tight text-fg">
      <AnryhMark className="size-6 shrink-0 text-brand" />
      <span className="truncate">{agencyName}</span>
      <span className="rounded-full bg-brand px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-brand-fg">crm</span>
    </Link>
  );
  const demoButton = demo ? (
    <button
      type="button"
      onClick={() => setDemoOpen(true)}
      className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand px-3 py-2 text-[13px] font-semibold text-brand-fg shadow-sm transition-opacity hover:opacity-90"
    >
      <AudioLines className="size-4" /> Demo call
    </button>
  ) : null;

  return (
    <>
      {/* Desktop: the sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-white/10 bg-[rgb(14_24_30/0.55)] backdrop-blur-xl lg:flex">
        <div className="flex h-16 items-center px-5">{brand}</div>
        {demoButton && <div className="px-4 pb-3 [&>button]:w-full">{demoButton}</div>}
        <nav aria-label="CRM" className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
          {places.map(({ href, label, icon: Icon }) => {
            const active = pathname.startsWith(href);
            return (
              <Link key={href} href={href} className={cn("relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors", active ? "text-fg" : "text-fg-muted hover:bg-white/[0.06] hover:text-fg")}>
                {active && <motion.span layoutId="crm-side-active" className="absolute inset-0 rounded-xl bg-white/[0.12]" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
                <Icon className={cn("relative size-4", active ? "text-brand" : "text-fg-faint")} />
                <span className="relative">{label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="space-y-2 border-t border-white/10 p-3">
          {omni && <p className="rounded-lg border border-brand/40 bg-brand/15 px-3 py-1.5 text-center text-[11px] font-medium text-brand">{OMNI_TITLE}</p>}
          {admin && (
            <Link href="/admin" className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-fg-muted transition-colors hover:bg-white/[0.06] hover:text-fg">
              <Shield className="size-4 text-fg-faint" /> Admin
            </Link>
          )}
          <div className="flex items-center gap-2 rounded-xl px-2 py-1.5">
            <Link href="/crm/settings#you" title="Your profile" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand">
              <PersonAvatar name={me.name} email={me.email} src={me.avatar} className="size-8 ring-1 ring-white/20" />
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium text-fg">{me.name || me.email.split("@")[0]}</span>
                <span className="block truncate text-[11px] text-fg-faint">{me.email}</span>
              </span>
            </Link>
            <button onClick={signOut} title="Sign out" aria-label="Sign out" className="rounded-lg p-2 text-fg-muted hover:bg-white/10 hover:text-fg">
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Phones and small tablets: a top bar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[rgb(14_24_30/0.6)] backdrop-blur-xl lg:hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          {brand}
          <div className="flex items-center gap-1">
            {admin && (
              <Link href="/admin" title="Admin" aria-label="Admin" className="rounded-lg p-2 text-fg-muted hover:bg-white/10 hover:text-fg">
                <Shield className="size-4" />
              </Link>
            )}
            <Link href="/crm/settings#you" title="Your profile">
              <PersonAvatar name={me.name} email={me.email} src={me.avatar} className="size-8 ring-1 ring-white/20" />
            </Link>
            <button onClick={signOut} title="Sign out" aria-label="Sign out" className="rounded-lg p-2 text-fg-muted hover:bg-white/10 hover:text-fg">
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
        <nav aria-label="CRM" className="flex items-center gap-1 overflow-x-auto px-3 pb-2">
          {places.map(({ href, label, icon: Icon }) => {
            const active = pathname.startsWith(href);
            return (
              <Link key={href} href={href} className={cn("flex shrink-0 items-center gap-2 rounded-xl px-3 py-1.5 text-[13px]", active ? "bg-white/[0.12] text-fg" : "text-fg-muted")}>
                <Icon className={cn("size-4", active ? "text-brand" : "text-fg-faint")} /> {label}
              </Link>
            );
          })}
          {demoButton && <div className="ml-auto shrink-0 [&>button]:py-1.5">{demoButton}</div>}
        </nav>
      </header>

      <div className="relative lg:pl-64">
        {banner}
        <main className="relative">{children}</main>
      </div>
      {demo && <DemoCallDialog open={demoOpen} onClose={() => setDemoOpen(false)} voice={demo} />}
    </>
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
