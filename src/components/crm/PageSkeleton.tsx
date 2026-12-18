import { CRM_PAGE } from "@/lib/crm/page-frame";

// What a CRM tab shows the moment you click it, while its data loads: the real heading, then placeholder
// blocks shaped like the page. Each tab's loading.tsx uses it, which also lets Next prefetch the tab.

const Block = ({ className = "" }: { className?: string }) => <div className={`animate-pulse rounded-2xl bg-white/[0.06] ${className}`} />;

type Shape = "dashboard" | "list" | "calendar" | "panels";

export function PageSkeleton({ eyebrow, title, shape }: { eyebrow?: string; title?: string; shape: Shape }) {
  return (
    <div className={`${CRM_PAGE} space-y-6`} aria-busy="true" aria-label={title ? `Loading ${title}` : "Loading"}>
      <header className="pt-2">
        {eyebrow ? <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-brand">{eyebrow}</p> : <Block className="h-3 w-16 rounded-md" />}
        {title ? <h1 className="mt-1.5 text-3xl font-semibold tracking-tight">{title}</h1> : <Block className="mt-2 h-8 w-56 rounded-lg" />}
        <Block className="mt-2.5 h-4 w-full max-w-md rounded-md" />
      </header>
      {shape === "dashboard" && (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-12">
          <div className="grid grid-cols-2 gap-3 sm:gap-5 md:col-span-2 xl:col-span-12 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => <Block key={i} className="h-32" />)}
          </div>
          <Block className="h-80 xl:col-span-8" />
          <Block className="h-80 xl:col-span-4" />
          <Block className="h-72 xl:col-span-8" />
          <Block className="h-72 xl:col-span-4" />
        </div>
      )}
      {shape === "list" && (
        <div className="space-y-3">
          <div className="flex gap-3">
            <Block className="h-10 flex-1 rounded-xl" />
            <Block className="h-10 w-28 rounded-xl" />
          </div>
          <div className="space-y-2 rounded-2xl bg-white/[0.03] p-3">
            {Array.from({ length: 8 }, (_, i) => <Block key={i} className="h-12 rounded-xl" />)}
          </div>
        </div>
      )}
      {shape === "calendar" && (
        <div className="grid gap-5 xl:grid-cols-12">
          <Block className="h-[32rem] xl:col-span-8" />
          <Block className="h-[32rem] xl:col-span-4" />
        </div>
      )}
      {shape === "panels" && (
        <div className="gap-6 xl:columns-2 [&>div]:mb-6 [&>div]:break-inside-avoid">
          <Block className="h-56" />
          <Block className="h-40" />
          <Block className="h-48" />
          <Block className="h-36" />
        </div>
      )}
    </div>
  );
}
