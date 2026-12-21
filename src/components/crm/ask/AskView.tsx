"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUp, Loader2, Mic, Square, X } from "lucide-react";
import { clear, send, stop, useChat, type Msg } from "@/components/crm/ask/chat";
import { ChangeCard } from "@/components/crm/ask/ChangeCard";
import { useMic } from "@/components/crm/ask/useMic";
import { MigzMark } from "@/components/dashboard/Migz";
import { Button, Panel } from "@/components/dashboard/ui";
import { MAX_QUESTION, pieces, type AskAnswer } from "@/lib/crm/ask/core";
import { cn } from "@/lib/utils";

const IDEAS = ["Who should I call today?", "Who said no?", "Who haven't we called yet?", "What happened this week?"];

export function AskView({ chatKey, canAsk, canSpeak, home, keysHref }: { chatKey: string; canAsk: boolean; canSpeak: boolean; home: boolean; keysHref: string | null }) {
  const { messages, busy } = useChat(chatKey);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // What was heard goes straight in as the question, on screen in their words. A change still waits for its button.
  const mic = useMic({ onHeard: (heard) => ask(heard, true), onProblem: setProblem });
  const listening = mic.state !== "off";

  useEffect(() => {
    if (messages.length) end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, busy]);
  useEffect(() => {
    const b = box.current;
    if (!b) return;
    b.style.height = "auto";
    b.style.height = `${Math.min(b.scrollHeight, 160)}px`;
  }, [text]);

  function ask(question: string, spoken = false) {
    if (busy || !question.trim()) return;
    setProblem(null);
    if (!spoken) setText("");
    void send(chatKey, question, spoken);
  }

  if (!canAsk) {
    return (
      <Panel className="px-5 py-4 text-[13px] text-fg-muted">
        {home ? (
          "Migz needs ANTHROPIC_API_KEY on the server to answer."
        ) : (
          <>
            Migz needs your agency&apos;s Claude key to answer, and your ElevenLabs key for the microphone.{" "}
            {keysHref ? (
              <Link href={keysHref} className="font-medium text-brand hover:underline">
                Add them on the Content page
              </Link>
            ) : (
              "Ask your agency's owner to add them on the Content page"
            )}
            .
          </>
        )}
      </Panel>
    );
  }

  return (
    <Panel className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        {!messages.length ? (
          <div className="flex min-h-full flex-col items-center justify-center text-center">
            <MigzMark active={false} />
            <p className="mt-3 text-sm font-medium">What do you want to know?</p>
            <div className="mt-4 flex max-w-lg flex-wrap justify-center gap-2">
              {IDEAS.map((i) => (
                <Button key={i} size="sm" disabled={listening} onClick={() => ask(i)}>
                  {i}
                </Button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-5" role="log" aria-label="Your chat with Migz">
            {messages.map((m) => (
              <Message key={m.id} m={m} chatKey={chatKey} />
            ))}
            {busy && (
              <div role="status" className="flex items-center gap-3 text-[13px] text-fg-muted">
                <MigzMark size="sm" active={false} />
                <Loader2 className="size-4 animate-spin" /> Looking through your CRM…
              </div>
            )}
            <div ref={end} />
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(text);
        }}
        className="border-t border-line p-3 sm:px-6 sm:py-4"
      >
        <div className="mx-auto max-w-3xl">
          {problem && (
            <p role="alert" className="mb-2 text-[13px] text-bad">
              {problem}
            </p>
          )}
          <div className="flex items-end gap-2">
            {listening ? (
              <div role="status" className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-xl border border-brand/50 bg-ink-high px-3 text-sm">
                {mic.state === "reading" ? <Loader2 className="size-4 shrink-0 animate-spin text-brand" /> : <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-bad motion-reduce:animate-none" />}
                <span className="truncate">
                  {mic.state === "reading" ? "Writing down what you said…" : mic.state === "starting" ? "Turning on the microphone…" : "Listening…"}
                  {mic.state === "recording" && <span className="hidden sm:inline"> Press the square when you&apos;re done.</span>}
                </span>
                {mic.state === "recording" && <span className="ml-auto shrink-0 font-mono text-[12px] text-fg-muted">{`${Math.floor(mic.seconds / 60)}:${String(mic.seconds % 60).padStart(2, "0")}`}</span>}
              </div>
            ) : (
              <textarea
                ref={box}
                rows={1}
                value={text}
                maxLength={MAX_QUESTION}
                aria-label="Ask Migz"
                placeholder="Ask about your clients…"
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  // Enter sends; Shift+Enter is a new line. Not while a word is still being composed (Japanese, Chinese…)
                  if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  ask(text);
                }}
                // 16px on phones: iPhones zoom in on anything smaller
                className="min-h-11 min-w-0 flex-1 resize-none rounded-xl border border-line bg-ink-high px-3 py-2.5 text-base text-fg placeholder:text-fg-faint focus:border-brand/60 focus:outline-none focus:ring-2 focus:ring-brand/15 sm:text-sm"
              />
            )}
            {mic.state === "recording" && (
              <Button type="button" variant="ghost" className="size-11 rounded-xl p-0" aria-label="Throw this recording away" title="Throw this recording away" onClick={() => mic.finish(false)}>
                <X />
              </Button>
            )}
            {canSpeak && (
              <Button
                type="button"
                variant={mic.state === "recording" ? "primary" : "secondary"}
                className="size-11 rounded-xl p-0"
                aria-label={mic.state === "recording" ? "Done talking" : "Ask by voice"}
                title={mic.state === "recording" ? "Done talking" : "Ask by voice"}
                disabled={busy || mic.state === "starting" || mic.state === "reading"}
                onClick={() => {
                  setProblem(null);
                  if (mic.state === "recording") mic.finish(true);
                  else void mic.start();
                }}
              >
                {mic.state === "recording" ? <Square /> : <Mic />}
              </Button>
            )}
            {busy ? (
              <Button type="button" className="size-11 rounded-xl p-0" aria-label="Stop" title="Stop" onClick={() => stop(chatKey)}>
                <Square />
              </Button>
            ) : (
              !listening && (
                <Button type="submit" variant="primary" className="size-11 rounded-xl p-0" aria-label="Send" title="Send" disabled={!text.trim()}>
                  <ArrowUp />
                </Button>
              )
            )}
          </div>
          {messages.length > 0 && (
            <button type="button" onClick={() => clear(chatKey)} className="mt-2 text-[12px] text-fg-muted hover:text-fg">
              Start a new chat
            </button>
          )}
        </div>
      </form>
    </Panel>
  );
}

function Message({ m, chatKey }: { m: Msg; chatKey: string }) {
  if (m.role === "user") {
    return (
      <div className="flex flex-col items-end gap-1">
        {m.spoken && (
          <span className="flex items-center gap-1 text-[12px] text-fg-muted">
            <Mic className="size-3" /> I heard
          </span>
        )}
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-brand/20 px-4 py-2.5 text-sm">{m.text}</p>
      </div>
    );
  }
  if (m.role === "error") {
    return (
      <p role="alert" className="text-[13px] text-bad">
        {m.text}
      </p>
    );
  }
  return (
    <div className="flex items-start gap-3">
      <MigzMark size="sm" active={false} />
      <div className="min-w-0 flex-1 space-y-3">
        <Answer {...m.answer} />
        {m.answer.proposals.map((p) => (
          <ChangeCard key={p.id} chatKey={chatKey} msgId={m.id} card={p} state={m.cards[p.id]} heard={m.heard} />
        ))}
      </div>
    </div>
  );
}

/** The answer as plain text with bold, lists and links to clients. Nothing else in it is treated as markup. */
function Answer({ text, clients }: Pick<AskAnswer, "text" | "clients">) {
  const line = (s: string) =>
    pieces(s, clients).map((p, i) =>
      p.client ? (
        <Link key={i} href={`/crm/clients/${p.client.id}`} className="font-medium text-brand hover:underline">
          {p.client.label}
        </Link>
      ) : p.bold ? (
        <strong key={i} className="font-semibold">
          {p.text}
        </strong>
      ) : (
        <Fragment key={i}>{p.text}</Fragment>
      ),
    );
  return (
    <div className="space-y-1.5 break-words text-sm leading-relaxed">
      {text.split("\n").map((l, i) => {
        const item = l.match(/^(\s*)(?:[-*•]|(\d+)[.)])\s+(.*)$/);
        if (!l.trim()) return null;
        if (!item) return <p key={i}>{line(l)}</p>;
        return (
          <p key={i} className={cn("flex gap-2", item[1].length > 1 && "pl-5")}>
            <span aria-hidden={!item[2]} className="shrink-0 text-fg-muted">
              {item[2] ? `${item[2]}.` : "•"}
            </span>
            <span className="min-w-0">{line(item[3])}</span>
          </p>
        );
      })}
    </div>
  );
}
