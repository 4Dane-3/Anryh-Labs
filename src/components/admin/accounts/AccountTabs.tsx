"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type AccountTab = { href: string; label: string; count?: number };

/** The workspace tabs for one client account; the current one is lit, counts show what needs staff. */
export function AccountTabs({ tabs }: { tabs: AccountTab[] }) {
  const pathname = usePathname();
  const base = tabs[0]?.href ?? "";
  return (
    <nav aria-label="Account" className="-mx-1 flex gap-0.5 overflow-x-auto rounded-2xl border border-white/15 bg-white/[0.06] p-1 backdrop-blur-xl">
      {tabs.map((t) => {
        const active = t.href === base ? pathname === base : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm transition-colors",
              active ? "bg-white/15 text-fg" : "text-fg-muted hover:bg-white/[0.06] hover:text-fg",
            )}
          >
            {t.label}
            {!!t.count && <span className="rounded-full bg-brand px-1.5 font-mono text-[11px] font-semibold leading-[18px] text-brand-fg">{t.count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
