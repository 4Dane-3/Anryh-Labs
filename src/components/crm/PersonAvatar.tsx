"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

/** Two letters from a name (or the email before the @) for when there's no picture. */
export function initials(name: string | null, email: string) {
  const words = (name?.trim() || email.split("@")[0]).split(/[\s._-]+/).filter((w) => /^\p{L}/u.test(w));
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase() || "?";
}

export function PersonAvatar({ name, email, src, className }: { name: string | null; email: string; src: string | null; className?: string }) {
  return (
    <Avatar className={className}>
      {/* crossOrigin: the site sends COEP require-corp, which blocks pictures from Supabase without it */}
      {src && <AvatarImage src={src} alt={name ?? email} crossOrigin="anonymous" className="object-cover" />}
      <AvatarFallback className="bg-white/10 text-[11px] font-semibold text-fg">{initials(name, email)}</AvatarFallback>
    </Avatar>
  );
}
