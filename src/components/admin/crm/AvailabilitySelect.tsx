"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setAvailability } from "@/app/admin/crm/actions";
import { AVAILABILITIES, AVAILABILITY_LABEL, type Availability } from "@/lib/crm/types";
import { selectClass } from "@/components/admin/crm/shared";
import { cn } from "@/lib/utils";

/** Which days to cold call a client, changed in place (the clients list and their page). */
export function AvailabilitySelect({ clientId, value, label, className }: { clientId: string; value: Availability | null | undefined; label: string; className?: string }) {
  const router = useRouter();
  const saved = value ?? "";
  // What was just picked, shown until the saved value catches up
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const shown = draft && draft.from === saved ? draft.to : saved;

  return (
    <>
      <select
        aria-label={label}
        value={shown}
        disabled={pending}
        onChange={(e) => {
          const v = e.target.value;
          setError(null);
          setDraft({ from: saved, to: v });
          start(async () => {
            const r = await setAvailability([clientId], v);
            if (r.ok) return router.refresh();
            setDraft(null);
            setError(r.error);
          });
        }}
        className={cn(selectClass, !shown && "text-fg-faint", className)}
      >
        <option value="">Not set</option>
        {AVAILABILITIES.map((a) => (
          <option key={a} value={a}>
            {AVAILABILITY_LABEL[a]}
          </option>
        ))}
      </select>
      {error && <p className="max-w-[220px] whitespace-normal px-1.5 text-[11px] text-bad">{error}</p>}
    </>
  );
}
