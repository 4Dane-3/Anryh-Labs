"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUp, Loader2, Square } from "lucide-react";
import { clear, send, stop, useChat, type Msg } from "@/components/crm/ask/chat";
import { ChangeCard } from "@/components/crm/ask/ChangeCard";
import { MigzMark } from "@/components/dashboard/Migz";
import { Button, Panel } from "@/components/dashboard/ui";
import { MAX_QUESTION, pieces, type AskAnswer } from "@/lib/crm/ask/core";
import { cn } from "@/lib/utils";

const IDEAS = ["Who should I call today?", "Who said no?", "Who haven't we called yet?", "What happened this week?"];

export function AskView({ chatKey, canAsk, home, keysHref }: { chatKey: string; canAsk: boolean; home: boolean; keysHref: string | null }) {
  const { messages, busy } = useChat(chatKey);
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (messages.length) end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, busy]);
  useEffect(() => {
    const b = box.current;
    if (!b) return;
    b.style.height = "auto";
    b.style.height = `${Math.min(b.scrollHeight, 160)}px`;
  }, [text]);

  function ask(question: string) {
    if (busy || !question.trim()) return;
    setText("");
    void send(chatKey, question);
  }

  if (!canAsk) {
    return (
      <Panel className="px-5 py-4 text-[13px] text-fg-muted">
        {home ? (
          "Migz needs ANTHROPIC_API_KEY on the server to answer."
        ) : (
          <>
            Migz needs your agency&apos;s Claude key to answer.{" "}
            {keysHref ? (
              <Link href={keysHref} className="font-medium text-brand hover:underline">
                Add it on the Content page
              </Link>
            ) : (
              "Ask your agency's owner to add it on the Content page"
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
                <Button key={i} size="sm" onClick={() => ask(i)}>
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
          <div className="flex items-end gap-2">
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
            {busy ? (
              <Button type="button" className="size-11 rounded-xl p-0" aria-label="Stop" title="Stop" onClick={() => stop(chatKey)}>
                <Square />
              </Button>
            ) : (
              <Button type="submit" variant="primary" className="size-11 rounded-xl p-0" aria-label="Send" title="Send" disabled={!text.trim()}>
                <ArrowUp />
              </Button>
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
      <div className="flex justify-end">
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
          <ChangeCard key={p.id} chatKey={chatKey} msgId={m.id} card={p} state={m.cards[p.id]} />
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
