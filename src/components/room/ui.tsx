import { cn } from "@/lib/utils";

// Small pieces the host's and the guest's room pages share.

/** A page with only a message on it. Light for clients, dark for us. */
export function RoomNotice({ title, body, light = false, children }: { title: string; body: string; light?: boolean; children?: React.ReactNode }) {
  return (
    <main className={cn("flex min-h-dvh items-center justify-center px-4", light ? "bg-slate-50 text-slate-900 [color-scheme:light]" : "bg-neutral-950 text-white [color-scheme:dark]")}>
      <div className={cn("w-full max-w-md rounded-2xl border p-7", light ? "border-slate-200 bg-white" : "border-white/10 bg-neutral-900")}>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        <p className={cn("mt-2 text-[15px] leading-relaxed", light ? "text-slate-600" : "text-neutral-400")}>{body}</p>
        {children}
      </div>
    </main>
  );
}

export function RoundButton({ on, danger, label, className, children, ...props }: React.ComponentProps<"button"> & { on?: boolean; danger?: boolean; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "flex size-11 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-40 [&_svg]:size-5",
        danger ? "bg-red-600 text-white hover:bg-red-500" : on ? "bg-white text-neutral-900 hover:bg-neutral-200" : "bg-neutral-800 text-white hover:bg-neutral-700",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

/** Asks our room API for something. Never throws: a dropped connection comes back as an error to show. */
export async function roomApi<T>(url: string, body: object): Promise<({ ok: true } & T) | { ok: false; error: string; status: number }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    return res.ok ? json : { ok: false, error: json.error ?? "Something went wrong. Try again.", status: res.status };
  } catch {
    return { ok: false, error: "No connection. Check your internet and try again.", status: 0 };
  }
}
