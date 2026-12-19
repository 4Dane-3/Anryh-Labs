"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { DateTime } from "luxon";
import { Area, AreaChart, CartesianGrid, XAxis } from "recharts";
import {
  AlarmClock,
  ArrowDown,
  ArrowUp,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Mail,
  MessageSquareText,
  Phone,
  PhoneCall,
  Settings2,
  Sparkles,
  TrendingDown,
  TrendingUp,
  UserPlus,
  Users,
  Video,
} from "lucide-react";
import { meetingPhone } from "@/lib/crm/phone-meeting";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { PersonAvatar } from "@/components/crm/PersonAvatar";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { saveDashboardLayout } from "@/app/crm/dashboard/actions";
import { DEFAULT_LAYOUT, moveWidget, WIDGETS, type Layout, type MyDayKind, type WidgetId } from "@/lib/crm/dashboard-core";
import type { DashboardData } from "@/lib/crm/dashboard";
import { cn } from "@/lib/utils";
import { OMNI_TITLE } from "@/lib/crm/access";

type Me = { name: string | null; email: string; avatar: string | null };
type Can = { clients: boolean; calendar: boolean };

// A 12-column grid: wide cards take 8, narrow ones 4, the numbers the whole row. Recent activity is two rows
// tall, so follow-ups and the team stack beside it. Dense packing fills any hole left by a hidden card.
const SPAN: Record<WidgetId, string> = {
  stats: "xl:col-span-12",
  myday: "xl:col-span-8",
  upcoming: "xl:col-span-4",
  activity_chart: "xl:col-span-8",
  pipeline: "xl:col-span-4",
  recent: "xl:col-span-8 xl:row-span-2",
  followups: "xl:col-span-4",
  team: "xl:col-span-4",
};

export function DashboardView({ data, me, agencyName, layout: saved, can }: { data: DashboardData; me: Me; agencyName: string; layout: Layout; can: Can }) {
  const [layout, setLayout] = useState<Layout>(saved);
  const [arranging, setArranging] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [, start] = useTransition();
  const allowed = (id: WidgetId) => WIDGETS.find((w) => w.id === id)!.needs.every((n) => can[n as keyof Can]);
  const shown = layout.order.filter((id) => allowed(id) && !layout.hidden.includes(id));

  const save = (next: Layout) => {
    setLayout(next);
    start(async () => {
      const r = await saveDashboardLayout(next);
      setNote(r.ok ? null : r.error);
    });
  };

  const hour = DateTime.now().setZone(data.timezone).hour;
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const first = me.name?.trim().split(/\s+/)[0];

  return (
    <TooltipProvider delayDuration={200}>
      <div className="space-y-5">
        <header className="flex flex-wrap items-center gap-4">
          <PersonAvatar name={me.name} email={me.email} src={me.avatar} className="size-12 ring-2 ring-white/15" />
          <div className="min-w-0 flex-1">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-brand">{agencyName} · {DateTime.now().setZone(data.timezone).toFormat("cccc, LLL d")}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
              {greeting}
              {first ? `, ${first}` : ""}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {data.myDayTotal ? `${data.myDayTotal} ${data.myDayTotal === 1 ? "thing needs" : "things need"} you today.` : "Nothing needs you right now. Nice work."}
              {!me.avatar && (
                <>
                  {" "}
                  <Link href="/crm/settings#you" className="text-brand underline-offset-2 hover:underline">
                    Add your picture
                  </Link>
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {arranging && (
              <Button size="sm" onClick={() => setArranging(false)}>
                Done
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <Settings2 /> Customize
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel>Show on my dashboard</DropdownMenuLabel>
                {WIDGETS.filter((w) => allowed(w.id)).map((w) => (
                  <DropdownMenuCheckboxItem
                    key={w.id}
                    checked={!layout.hidden.includes(w.id)}
                    onSelect={(e) => e.preventDefault()}
                    onCheckedChange={(on) => save({ ...layout, hidden: on ? layout.hidden.filter((h) => h !== w.id) : [...layout.hidden, w.id] })}
                  >
                    {w.label}
                  </DropdownMenuCheckboxItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setArranging(true)}>Rearrange…</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => save(DEFAULT_LAYOUT)}>Reset to default</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        {note && <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">{note}</p>}

        <div className="grid grid-flow-row-dense gap-5 md:grid-cols-2 xl:grid-cols-12">
          {shown.map((id, i) => (
            <div key={id} className={cn("relative min-w-0", id === "stats" && "md:col-span-2", SPAN[id])}>
              {arranging && (
                <div className="absolute right-3 top-3 z-10 flex gap-1">
                  <Button size="icon" variant="secondary" className="size-7" disabled={i === 0} aria-label="Move up" onClick={() => save(moveWidget(layout, id, -1))}>
                    <ArrowUp />
                  </Button>
                  <Button size="icon" variant="secondary" className="size-7" disabled={i === shown.length - 1} aria-label="Move down" onClick={() => save(moveWidget(layout, id, 1))}>
                    <ArrowDown />
                  </Button>
                </div>
              )}
              <Widget id={id} data={data} me={me} />
            </div>
          ))}
          {!shown.length && (
            <Card className="md:col-span-2 xl:col-span-12">
              <CardContent className="py-10 text-center text-sm text-muted-foreground">Every widget is hidden. Turn some back on from Customize.</CardContent>
            </Card>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}

function Widget({ id, data, me }: { id: WidgetId; data: DashboardData; me: Me }) {
  switch (id) {
    case "myday":
      return <MyDay data={data} />;
    case "stats":
      return <Stats data={data} />;
    case "activity_chart":
      return <ActivityChart data={data} />;
    case "pipeline":
      return <Pipeline data={data} />;
    case "upcoming":
      return <Upcoming data={data} />;
    case "followups":
      return <FollowUps data={data} />;
    case "recent":
      return <Recent data={data} />;
    case "team":
      return <Team data={data} me={me} />;
  }
}

const KIND: Record<MyDayKind, { icon: typeof Phone; label: string; tone: string }> = {
  overdue_task: { icon: AlarmClock, label: "Overdue", tone: "bg-destructive/15 text-destructive" },
  callback: { icon: PhoneCall, label: "Callback", tone: "bg-[#f5b971]/15 text-[#f5b971]" },
  meeting_confirm: { icon: CalendarClock, label: "Confirm", tone: "bg-[#f5b971]/15 text-[#f5b971]" },
  meeting_today: { icon: CalendarCheck, label: "Meeting", tone: "bg-[#7cc6ff]/15 text-[#7cc6ff]" },
  task_today: { icon: ClipboardCheck, label: "Today", tone: "bg-primary/15 text-primary" },
  outcome: { icon: CheckCircle2, label: "Outcome", tone: "bg-[#c9a7ff]/15 text-[#c9a7ff]" },
  new_lead: { icon: UserPlus, label: "New lead", tone: "bg-primary/15 text-primary" },
};

function MyDay({ data }: { data: DashboardData }) {
  return (
    <Card className="h-full gap-4 backdrop-blur-xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" /> My Day
        </CardTitle>
        <CardDescription>The most important things to do today, most urgent first.</CardDescription>
        {data.myDayTotal > data.myDay.length && (
          <CardAction>
            <Badge variant="secondary">+{data.myDayTotal - data.myDay.length} more</Badge>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="px-3">
        {data.myDay.length ? (
          <ul className="space-y-1">
            {data.myDay.map((item, i) => {
              const k = KIND[item.kind];
              return (
                <li key={`${item.kind}-${item.clientId}-${i}`}>
                  <Link href={item.href} className="group flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-white/[0.06]">
                    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", k.tone)}>
                      <k.icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{item.title}</span>
                      <span className="block truncate text-[12px] text-muted-foreground">{item.detail}</span>
                    </span>
                    <Badge variant="outline" className={cn("hidden border-transparent sm:inline-flex", k.tone)}>
                      {k.label}
                    </Badge>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <CheckCircle2 className="size-8 text-primary" />
            <p className="text-sm font-medium">You&apos;re all caught up</p>
            <p className="max-w-xs text-[13px] text-muted-foreground">No overdue tasks, callbacks or meetings waiting on you. New leads show up here as they come in.</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Trend({ value }: { value: number | null }) {
  if (value === null) return <span className="text-[12px] text-muted-foreground">no data last week</span>;
  const up = value >= 0;
  return (
    <Badge variant="outline" className={cn("border-transparent", up ? "bg-primary/15 text-primary" : "bg-destructive/15 text-destructive")}>
      {up ? <TrendingUp /> : <TrendingDown />}
      {up ? "+" : ""}
      {value}%
    </Badge>
  );
}

function Stat({ title, value, footer, trend, href, icon: Icon }: { title: string; value: string; footer: string; trend?: number | null; href: string; icon: typeof Phone }) {
  return (
    <Link href={href} className="block">
      <Card className="h-full gap-3 py-5 backdrop-blur-xl transition-colors hover:border-white/25">
        <CardHeader className="px-5">
          <CardDescription className="flex items-center gap-2">
            <Icon className="size-3.5" /> {title}
          </CardDescription>
          <CardTitle className="text-3xl font-semibold tabular-nums">{value}</CardTitle>
          {trend !== undefined && (
            <CardAction>
              <Trend value={trend} />
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="px-5 text-[12px] text-muted-foreground">{footer}</CardContent>
      </Card>
    </Link>
  );
}

function Stats({ data }: { data: DashboardData }) {
  const s = data.stats;
  return (
    <div className="grid h-full grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-4">
      <Stat title="New leads this week" value={String(s.newLeads.value)} trend={s.newLeads.change} footer="vs. the 7 days before" href="/crm/clients?status=lead" icon={UserPlus} />
      <Stat title="Calls this week" value={String(s.calls.value)} trend={s.calls.change} footer={`${s.calls.mine} by you`} href="/crm/clients" icon={Phone} />
      <Stat title="Meetings next 7 days" value={String(s.meetingsWeek)} footer="invited or confirmed" href="/crm/calendar" icon={CalendarCheck} />
      <Stat title="Active clients" value={String(s.activeClients)} footer={s.winRate === null ? `${s.total} in the CRM` : `${s.winRate}% win rate · ${s.total} in the CRM`} href="/crm/clients?status=client" icon={Users} />
    </div>
  );
}

const chartConfig = {
  leads: { label: "New leads", color: "var(--chart-1)" },
  calls: { label: "Calls", color: "var(--chart-2)" },
} satisfies ChartConfig;

function ActivityChart({ data }: { data: DashboardData }) {
  const total = data.chart.reduce((n, d) => n + d.leads + d.calls, 0);
  return (
    <Card className="h-full gap-4 backdrop-blur-xl">
      <CardHeader>
        <CardTitle>Leads and calls</CardTitle>
        <CardDescription>Every day for the last 14 days</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col px-2 sm:px-6">
        {total ? (
          <ChartContainer config={chartConfig} className="aspect-auto min-h-[240px] w-full flex-1">
            <AreaChart data={data.chart} margin={{ left: 4, right: 4 }}>
              <defs>
                <linearGradient id="fillLeads" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-leads)" stopOpacity={0.5} />
                  <stop offset="95%" stopColor="var(--color-leads)" stopOpacity={0.05} />
                </linearGradient>
                <linearGradient id="fillCalls" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-calls)" stopOpacity={0.45} />
                  <stop offset="95%" stopColor="var(--color-calls)" stopOpacity={0.05} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} strokeOpacity={0.15} />
              <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} minTickGap={28} tickFormatter={(d: string) => DateTime.fromISO(d).toFormat("LLL d")} />
              <ChartTooltip cursor={false} content={<ChartTooltipContent indicator="dot" labelFormatter={(d) => DateTime.fromISO(String(d)).toFormat("cccc, LLL d")} />} />
              <Area dataKey="calls" type="monotone" fill="url(#fillCalls)" stroke="var(--color-calls)" strokeWidth={2} />
              <Area dataKey="leads" type="monotone" fill="url(#fillLeads)" stroke="var(--color-leads)" strokeWidth={2} />
              <ChartLegend content={<ChartLegendContent />} />
            </AreaChart>
          </ChartContainer>
        ) : (
          <p className="py-16 text-center text-sm text-muted-foreground">No leads or calls in the last 14 days yet.</p>
        )}
      </CardContent>
    </Card>
  );
}

function Pipeline({ data }: { data: DashboardData }) {
  const max = Math.max(1, ...data.pipeline.map((p) => p.count));
  return (
    <Card className="h-full gap-4 backdrop-blur-xl">
      <CardHeader>
        <CardTitle>Pipeline</CardTitle>
        <CardDescription>Where every client stands</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {data.pipeline.map((p) => (
          <Link key={p.status} href={`/crm/clients?status=${p.status}`} className="block space-y-1.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <div className="flex items-center justify-between text-[13px]">
              <span className={p.status === "lost" ? "text-muted-foreground" : ""}>{p.label}</span>
              <span className="tabular-nums text-muted-foreground">{p.count}</span>
            </div>
            <Progress value={(p.count / max) * 100} className={cn("h-1.5 bg-white/10", p.status === "lost" && "[&>div]:bg-white/30")} />
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}

function Upcoming({ data }: { data: DashboardData }) {
  return (
    <Card className="h-full gap-4 backdrop-blur-xl">
      <CardHeader>
        <CardTitle>Upcoming meetings</CardTitle>
        <CardDescription>Next 7 days</CardDescription>
        <CardAction>
          <Button asChild variant="ghost" size="sm">
            <Link href="/crm/calendar">Calendar</Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-2">
        {data.upcoming.length ? (
          data.upcoming.map((m) => {
            const at = DateTime.fromISO(m.startsAt).setZone(data.timezone);
            return (
              <div key={m.id} className="flex items-center gap-3 rounded-lg border border-white/10 p-2.5">
                <div className="flex w-11 shrink-0 flex-col items-center rounded-md bg-white/[0.06] py-1">
                  <span className="text-[10px] uppercase text-muted-foreground">{at.toFormat("LLL")}</span>
                  <span className="text-base font-semibold leading-none">{at.toFormat("d")}</span>
                </div>
                <Link href={m.clientId ? `/crm/clients/${m.clientId}` : "/crm/calendar"} className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{m.clientLabel}</p>
                  <p className="truncate text-[12px] text-muted-foreground">
                    {at.toFormat("ccc h:mm a")} · {m.status === "confirmed" ? "Confirmed" : "Not confirmed yet"}
                  </p>
                </Link>
                {m.url && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button asChild size="icon" variant="ghost" className="size-8">
                        <a href={m.url} target="_blank" rel="noreferrer" aria-label={meetingPhone(m.url) ? "Call them" : "Join the meeting"}>
                          {meetingPhone(m.url) ? <Phone /> : <Video />}
                        </a>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{meetingPhone(m.url) ? `Call ${meetingPhone(m.url)}` : "Join the meeting"}</TooltipContent>
                  </Tooltip>
                )}
              </div>
            )
          })
        ) : (
          <p className="py-6 text-center text-[13px] text-muted-foreground">No meetings in the next 7 days.</p>
        )}
      </CardContent>
    </Card>
  );
}

function FollowUps({ data }: { data: DashboardData }) {
  return (
    <Card className="h-full gap-4 backdrop-blur-xl">
      <CardHeader>
        <CardTitle>Follow-ups going out</CardTitle>
        <CardDescription>Next emails in active sequences</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {data.followups.length ? (
          data.followups.map((f) => (
            <Link key={f.clientId} href={`/crm/clients/${f.clientId}`} className="block space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[13px]">
                <span className="flex min-w-0 items-center gap-2 truncate">
                  <Mail className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{f.clientLabel}</span>
                </span>
                <span className="shrink-0 text-[12px] text-muted-foreground">{f.next ? DateTime.fromISO(f.next).toRelative() : "soon"}</span>
              </div>
              <Progress value={(f.sent / Math.max(1, f.max)) * 100} className="h-1.5 bg-white/10" />
              <p className="text-[11px] text-muted-foreground">
                {f.sent} of {f.max} sent
              </p>
            </Link>
          ))
        ) : (
          <p className="py-6 text-center text-[13px] text-muted-foreground">No follow-up sequences running. Start one from the Clients list.</p>
        )}
      </CardContent>
    </Card>
  );
}

function Recent({ data }: { data: DashboardData }) {
  return (
    <Card className="h-full gap-4 backdrop-blur-xl">
      <CardHeader>
        <CardTitle>Recent activity</CardTitle>
        <CardDescription>Notes and calls across the team</CardDescription>
      </CardHeader>
      <CardContent>
        {data.activity.length ? (
          <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-white/10">
            {data.activity.map((a) => (
              <li key={a.id} className="relative flex gap-3">
                <PersonAvatar name={a.by.name} email={a.by.name} src={a.by.avatar} className="size-8 ring-4 ring-[#2e3032]" />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px]">
                    <span className="font-medium">{a.by.name}</span>
                    <span className="text-muted-foreground"> {a.kind === "call" ? "called" : "noted on"} </span>
                    {a.clientId ? (
                      <Link href={`/crm/clients/${a.clientId}`} className="font-medium hover:underline">
                        {a.clientLabel}
                      </Link>
                    ) : (
                      <span className="font-medium">{a.clientLabel}</span>
                    )}
                    <span className="text-[12px] text-muted-foreground"> · {DateTime.fromISO(a.at).toRelative()}</span>
                  </p>
                  <div className="mt-0.5 flex items-start gap-1.5 text-[12px] text-muted-foreground">
                    {a.kind === "call" ? <Phone className="mt-0.5 size-3 shrink-0" /> : <MessageSquareText className="mt-0.5 size-3 shrink-0" />}
                    <p className="line-clamp-2 min-w-0">{a.text}</p>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="py-6 text-center text-[13px] text-muted-foreground">Notes and calls show up here as your team works.</p>
        )}
      </CardContent>
    </Card>
  );
}

function Team({ data, me }: { data: DashboardData; me: Me }) {
  return (
    <Card className="h-full gap-4 backdrop-blur-xl">
      <CardHeader>
        <CardTitle>Team</CardTitle>
        <CardDescription>{data.team.length} {data.team.length === 1 ? "person" : "people"} in this CRM</CardDescription>
        <CardAction>
          <Button asChild variant="ghost" size="sm">
            <Link href="/crm/settings#team">Manage</Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3">
        {data.team.map((m) => (
          <div key={m.id} className="flex items-center gap-3">
            <PersonAvatar name={m.name} email={m.email} src={m.avatar} className="size-9" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm">
                {m.name || m.email}
                {m.email === me.email && <span className="text-[12px] text-muted-foreground"> (you)</span>}
              </p>
              <p className={cn("truncate text-[12px]", m.omni ? "text-primary" : "text-muted-foreground")}>{m.omni ? OMNI_TITLE : m.role === "owner" ? "Owner" : "Member"}</p>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
