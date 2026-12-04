import { redirect } from "next/navigation";

export default async function OldCalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = new URLSearchParams(Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === "string"));
  redirect(`/crm/calendar${sp.size ? `?${sp}` : ""}`);
}
