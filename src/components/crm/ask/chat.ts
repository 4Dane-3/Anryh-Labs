"use client";

import { useSyncExternalStore } from "react";
import { cardLine, MAX_TURNS, type AskAnswer, type AskTurn, type Proposal } from "@/lib/crm/ask/core";

// The chat, kept while the CRM is open in this tab so moving between pages (or opening a client Migz named) doesn't
// lose it, and gone on a reload. One per person and agency, so nobody sees another's. Nothing is stored on a server.

export type CardState = { step: "ready" | "working" | "done" | "failed" | "dismissed" | "undone"; message?: string; trashId?: string };
export type Msg = { id: string; role: "user"; text: string; spoken: boolean } | { id: string; role: "migz"; answer: AskAnswer; cards: Record<string, CardState>; /** The question it answers, when that was spoken */ heard?: string } | { id: string; role: "error"; text: string };
export type Chat = { messages: Msg[]; busy: boolean };

const EMPTY: Chat = { messages: [], busy: false };
const chats = new Map<string, Chat>();
const running = new Map<string, AbortController>();
const listeners = new Set<() => void>();

const put = (key: string, chat: Chat) => {
  chats.set(key, chat);
  listeners.forEach((l) => l());
};
const get = (key: string) => chats.get(key) ?? EMPTY;
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useChat = (key: string) => useSyncExternalStore(subscribe, () => get(key), () => EMPTY);

const RESULT: Record<CardState["step"], string> = { ready: "not pressed yet", working: "running", done: "confirmed", failed: "didn't work", dismissed: "they said no", undone: "confirmed, then undone" };
const outcome = (p: Proposal, s: CardState) => cardLine(p, s.message ? `${RESULT[s.step]}: ${s.message}` : RESULT[s.step]);

/** What Migz is told of the chat so far, with what became of each card. */
const turnsOf = (messages: Msg[]): AskTurn[] =>
  messages
    .flatMap((m): AskTurn[] => (m.role === "user" ? [{ role: "user", text: m.text }] : m.role === "migz" ? [{ role: "migz", text: m.answer.text, cards: m.answer.proposals.map((p) => outcome(p, m.cards[p.id])) }] : []))
    .slice(-MAX_TURNS);

export async function send(key: string, question: string, spoken: boolean) {
  const before = get(key);
  if (before.busy || !question.trim()) return;
  const id = crypto.randomUUID();
  put(key, { busy: true, messages: [...before.messages, { id, role: "user", text: question.trim(), spoken }] });
  const abort = new AbortController();
  running.set(key, abort);
  let said: Msg;
  try {
    const res = await fetch("/api/crm/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question, spoken, turns: turnsOf(before.messages) }), signal: abort.signal });
    const body = (await res.json().catch(() => null)) as (AskAnswer & { error?: string }) | null;
    said =
      res.ok && body
        ? { id: crypto.randomUUID(), role: "migz", answer: body, cards: Object.fromEntries(body.proposals.map((p) => [p.id, { step: "ready" as const }])), heard: spoken ? question.trim() : undefined }
        : { id: crypto.randomUUID(), role: "error", text: body?.error ?? "Migz couldn't answer just now. Try again." };
  } catch {
    said = { id: crypto.randomUUID(), role: "error", text: abort.signal.aborted ? "Stopped." : "Couldn't reach Migz. Check your connection and try again." };
  }
  // Cleared, or cleared and asked again, while this was on its way: its answer has nowhere to go
  if (running.get(key) !== abort) return;
  running.delete(key);
  put(key, { busy: false, messages: [...get(key).messages, said] });
}

export const stop = (key: string) => running.get(key)?.abort();

export function clear(key: string) {
  const r = running.get(key);
  running.delete(key);
  r?.abort();
  put(key, EMPTY);
}

export function setCard(key: string, msgId: string, cardId: string, state: CardState) {
  const chat = get(key);
  put(key, { ...chat, messages: chat.messages.map((m) => (m.id === msgId && m.role === "migz" ? { ...m, cards: { ...m.cards, [cardId]: state } } : m)) });
}
