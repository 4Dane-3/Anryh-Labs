"use client";

import { useState } from "react";
import { CONTACT_EMAIL } from "@/lib/contact";

/** The "for agencies" waitlist form. */
export function WaitlistForm() {
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const entry = Object.fromEntries(new FormData(e.currentTarget));
    setState("sending");
    setError("");
    try {
      const res = await fetch("/api/waitlist", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(entry) });
      const out = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) return setState("done");
      setError(out.error ?? `that didn't go through. try again, or email ${CONTACT_EMAIL}.`);
    } catch {
      setError("you seem to be offline. check your connection and try again.");
    }
    setState("idle");
  }

  if (state === "done")
    return (
      <div className="sb-form" id="waitlist" role="status">
        <h2 className="cx-wait__h">you&apos;re on the list.</h2>
        <p className="sb-form__note">we&apos;ll email you when the community opens.</p>
      </div>
    );

  return (
    <form onSubmit={submit} className="sb-form" id="waitlist">
      <h2 className="cx-wait__h">join the waitlist</h2>
      <div className="sb-form__two">
        <div>
          <label htmlFor="w-name" className="sb-label">
            name
          </label>
          <input id="w-name" name="name" required maxLength={100} autoComplete="name" className="sb-input" />
        </div>
        <div>
          <label htmlFor="w-email" className="sb-label">
            email
          </label>
          <input id="w-email" name="email" type="email" required maxLength={254} autoComplete="email" className="sb-input" />
        </div>
      </div>
      <div>
        <label htmlFor="w-agency" className="sb-label">
          agency name (optional)
        </label>
        <input id="w-agency" name="agency" maxLength={120} autoComplete="organization" className="sb-input" />
      </div>
      <div>
        <label htmlFor="w-wants" className="sb-label">
          what do you want help with first? (optional)
        </label>
        <textarea id="w-wants" name="wants" rows={3} maxLength={500} className="sb-input" />
      </div>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="cx-wait__trap" />
      <button type="submit" disabled={state === "sending"} className="sb-cta sb-form__go">
        {state === "sending" ? "adding you…" : "join the waitlist"}
      </button>
      <p className="sb-form__note" role={error ? "alert" : undefined}>
        {error || "we'll only email you about the community."}
      </p>
    </form>
  );
}
