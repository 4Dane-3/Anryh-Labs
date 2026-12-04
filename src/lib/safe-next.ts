/** A `next` redirect target, only if it's a path on this site (never "//evil.com" or a full URL). */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  return next.slice(0, 300);
}
