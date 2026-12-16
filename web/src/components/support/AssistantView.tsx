"use client";

// The assistant side of the chat panel: a free, rule-based helper that answers from the product's own help topics.
// It returns three grid rows (header, conversation, footer) that fill the panel. The conversation is kept in memory and in
// sessionStorage for this tab only; nothing is sent anywhere until the person asks something.
import { startTour } from "@/lib/guide/roletour";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { BrandDots } from "@/components/app/BrandDots";
import { Icon } from "@/components/Icon";
import { tk, type MessageKey } from "@/lib/i18n";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import {
  CHIP_KEYS, GREETING_KEYS, MAX_ASK, audienceOf, firstName, needsHuman, parseStored, quickStarts, trimHistory,
  type AssistantProfile, type BotMsg,
} from "@/lib/support/bot";
import { runBotAction } from "@/lib/support/bot-actions";
import { botApi } from "@/lib/support/api";
import { pathOnly } from "@/lib/support/context";
import type { BotAction, BotAnswer } from "@/lib/support/types";
import a from "./assistant.module.css";
import s from "./support.module.css";

const STORE = "support:bot";
const PHONE = "(max-width: 520px)";
let counter = 0;
const nextId = () => `m${Date.now().toString(36)}${(counter += 1)}`;

const KEYS = {
  handed: tk("support.bot.handedOver"),
} satisfies Record<string, MessageKey>;

/** A link from the server is followed only when it stays inside the app or the site. */
export const isInternalHref = (href: string) => href.startsWith("/") && !href.startsWith("//");

function load(): BotMsg[] {
  try {
    return parseStored(sessionStorage.getItem(STORE));
  } catch {
    return [];
  }
}
function save(list: BotMsg[]) {
  try {
    if (list.length) sessionStorage.setItem(STORE, JSON.stringify(list));
    else sessionStorage.removeItem(STORE);
  } catch {
    /* private window: the conversation is lost on reload */
  }
}

export interface AssistantViewProps {
  open: boolean;
  onClose: () => void;
  profile?: AssistantProfile;
  workspaceId?: string;
  /** Carry the conversation to a person (the live chat). */
  onHandoff: (history: BotMsg[]) => void;
}

export function AssistantView({ open, onClose, profile, workspaceId, onHandoff }: AssistantViewProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [history, setHistory] = useState<BotMsg[]>([]);
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [confirming, setConfirming] = useState<{ msg: string; action: BotAction } | null>(null);
  const [running, setRunning] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const historyRef = useRef<BotMsg[]>([]);
  historyRef.current = history;

  useEffect(() => {
    setHistory(load());
    setReady(true);
  }, []);
  useEffect(() => {
    if (ready) save(history);
  }, [history, ready]);
  useEffect(() => {
    if (open) window.setTimeout(() => field.current?.focus(), 50);
  }, [open]);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [history.length, waiting, confirming]);

  const push = useCallback((m: BotMsg) => setHistory((h) => trimHistory([...h, m])), []);
  const kind = audienceOf(profile);
  const name = firstName(profile);
  const started = history.some((m) => m.kind === "user");
  const lastBot = [...history].reverse().find((m) => m.kind === "bot");
  const showHuman = needsHuman(history) && !waiting;

  async function ask(text: string, topic?: string) {
    const clean = text.trim().slice(0, MAX_ASK);
    if (!clean || waiting) return;
    setConfirming(null);
    push({ id: nextId(), kind: "user", text: clean });
    setDraft("");
    setWaiting(true);
    try {
      const answer = await botApi.ask({
        text: clean, language: locale === "ar" ? "ar" : "en", path: pathOnly(window.location.pathname) || undefined,
        workspace_id: workspaceId, topic,
      });
      push({ id: nextId(), kind: "bot", answer });
    } catch (e) {
      push({ id: nextId(), kind: "sys", tone: "bad", text: apiErrorText(e, t, "support.bot.errorAsk") });
    } finally {
      setWaiting(false);
      window.setTimeout(() => field.current?.focus(), 0);
    }
  }

  function talk() {
    push({ id: nextId(), kind: "sys", text: t(KEYS.handed) });
    onHandoff([...historyRef.current]);
  }

  async function vote(id: string, answer: BotAnswer, helpful: boolean) {
    setHistory((h) => h.map((m) => (m.id === id && m.kind === "bot" ? { ...m, vote: helpful ? "up" : "down" } : m)));
    try {
      await botApi.feedback(answer.id, helpful);
    } catch {
      /* a lost vote is not worth a message */
    }
  }

  async function run(action: BotAction) {
    setConfirming(null);
    if (action.id === "talk_to_human") {
      talk();
      return;
    }
    setRunning(true);
    try {
      const r = await runBotAction(action.id, {
        t, profile, workspaceId, history: historyRef.current,
        go: (href) => { router.push(href); if (window.matchMedia(PHONE).matches) onClose(); },
        talk,
        leave: (url) => window.location.assign(url),
      });
      if (r.text) push({ id: nextId(), kind: "sys", tone: r.ok ? "ok" : "bad", text: r.text });
    } finally {
      setRunning(false);
    }
  }

  const followLink = () => {
    // On a phone the panel covers the whole screen, so it steps aside to show the page.
    if (window.matchMedia(PHONE).matches) onClose();
  };

  return (
    <>
      <div className={`${s.chathead} ${a.head}`}>
        <BrandDots size="s" />
        <div className={a.titles}>
          <b id="support-chat-title">{t("support.bot.name")}</b>
          <small>{t("support.bot.sub")}</small>
        </div>
        <button type="button" className={`${a.human}`} onClick={talk}>
          <Icon name="chat" size="s" />{t("support.bot.human")}
        </button>
        <button type="button" className={`${s.panelbtn} ${a.close}`} aria-label={t("support.chat.close")} onClick={onClose}><Icon name="x" size="s" /></button>
      </div>

      <div className={a.log} ref={log} role="log" aria-live="polite" aria-label={t("support.bot.logLabel")}>
        <div className={`${a.bubble} ${a.bot}`}>
          {name && <b className={a.hello}>{t("support.bot.hello", { name })}</b>}
          <p>{t(GREETING_KEYS[kind])}</p>
        </div>
        {!started && (
          <div className={a.chips} role="group" aria-label={t("support.bot.chipsLabel")}>
            {quickStarts(kind).map((c) => (
              <button key={c} type="button" className={a.chip} disabled={waiting} onClick={() => { if (c === "tour") { startTour(); if (window.matchMedia(PHONE).matches) onClose(); } else void ask(t(CHIP_KEYS[c])); }}>{t(CHIP_KEYS[c])}</button>
            ))}
          </div>
        )}

        {history.map((m) => {
          if (m.kind === "user") return <div key={m.id} className={`${a.bubble} ${a.me}`}><p dir="auto">{m.text}</p></div>;
          if (m.kind === "sys") return <div key={m.id} className={`${a.sys} ${m.tone === "bad" ? a.bad : m.tone === "ok" ? a.ok : ""}`} role={m.tone === "bad" ? "alert" : "status"}>{m.text}</div>;
          const x = m.answer;
          const last = lastBot?.id === m.id;
          return (
            <div key={m.id} className={`${a.bubble} ${a.bot}`}>
              {x.title && <b className={a.title} dir="auto">{x.title}</b>}
              {x.answer.split(/\n{2,}/).filter(Boolean).map((p, i) => <p key={i} dir="auto">{p}</p>)}
              {x.steps.length > 0 && <ol className={a.steps} dir="auto">{x.steps.map((st, i) => <li key={i}>{st}</li>)}</ol>}
              {x.locked && (
                <div className={a.locked} role="note">
                  <Icon name="lock" size="s" />
                  <span dir="auto"><b>{t("support.bot.locked")}</b> {x.locked.message}</span>
                  {isInternalHref(x.locked.href) && <Link className={a.linkbtn} href={x.locked.href} onClick={followLink}>{t("support.bot.lockedLink")}</Link>}
                </div>
              )}
              {x.links.some((l) => isInternalHref(l.href)) && (
                <div className={a.links}>
                  {x.links.filter((l) => isInternalHref(l.href)).map((l) => <Link key={l.href + l.label} className={a.linkbtn} href={l.href} onClick={followLink}>{l.label}<Icon name="arrow" size="s" /></Link>)}
                </div>
              )}
              {last && x.actions.length > 0 && (
                <div className={a.actions}>
                  {x.actions.map((ac) => (
                    <button key={ac.id} type="button" className={a.action} disabled={running} onClick={() => (ac.id === "talk_to_human" ? talk() : setConfirming({ msg: m.id, action: ac }))}>{ac.label}</button>
                  ))}
                </div>
              )}
              {confirming?.msg === m.id && (
                <div className={a.confirm} role="alertdialog" aria-label={confirming.action.label}>
                  <span dir="auto">{confirming.action.confirm}</span>
                  <span className={a.confirmrow}>
                    <button type="button" className={a.yes} disabled={running} onClick={() => void run(confirming.action)}>{t("support.bot.yes")}</button>
                    <button type="button" className={a.no} onClick={() => { setConfirming(null); push({ id: nextId(), kind: "sys", text: t("support.bot.cancelled") }); }}>{t("support.bot.no")}</button>
                  </span>
                </div>
              )}
              {last && x.quick_replies.length > 0 && (
                <div className={a.chips}>
                  {x.quick_replies.map((q) => <button key={q.topic + q.label} type="button" className={a.chip} disabled={waiting} onClick={() => void ask(q.label, q.topic)}>{q.label}</button>)}
                </div>
              )}
              <div className={a.vote}>
                {m.vote ? <span className={a.thanks}>{t("support.bot.thanks")}</span> : (
                  <>
                    <span>{t("support.bot.helpfulQ")}</span>
                    <button type="button" className={a.thumb} aria-label={t("support.bot.yesHelpful")} onClick={() => void vote(m.id, x, true)}><Icon name="check" size="s" /></button>
                    <button type="button" className={a.thumb} aria-label={t("support.bot.noHelpful")} onClick={() => void vote(m.id, x, false)}><Icon name="x" size="s" /></button>
                  </>
                )}
              </div>
            </div>
          );
        })}

        {waiting && (
          <div className={`${a.bubble} ${a.bot} ${a.typing}`} role="status">
            <i /><i /><i /><span className="sr-only">{t("support.bot.typing")}</span>
          </div>
        )}
        {showHuman && (
          <div className={a.humancard}>
            <p>{t("support.bot.humanNote")}</p>
            <button type="button" className={a.humanbig} onClick={talk}><Icon name="chat" size="s" />{t("support.bot.human")}</button>
          </div>
        )}
      </div>

      <form className={`${s.chatform} ${a.form}`} onSubmit={(e) => { e.preventDefault(); void ask(draft); }}>
        <div className={a.compose}>
          <textarea
            ref={field}
            rows={1}
            value={draft}
            maxLength={MAX_ASK}
            dir="auto"
            placeholder={t("support.bot.ph")}
            aria-label={t("support.bot.ph")}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(draft); } }}
          />
          <button className={a.send} disabled={waiting || !draft.trim()} aria-label={t("support.bot.send")}><Icon name="arrow" size="s" /></button>
        </div>
        <div className={a.foot}>
          <span>{t("support.bot.free")}</span>
          {history.length > 0 && <button type="button" className="linkbtn" onClick={() => { setHistory([]); setConfirming(null); }}>{t("support.bot.clear")}</button>}
        </div>
      </form>
    </>
  );
}
