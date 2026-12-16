"use client";

// One conversation: header with a menu, the message log (bubbles, day separators, ticks, typing), and the composer.
import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { BrandDots } from "@/components/app/BrandDots";
import { useToast } from "@/components/app/ui";
import { Icon } from "@/components/Icon";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { netApi } from "@/lib/network/api";
import { NETWORK_KEYS, bumpConversation, clearUnread, mergeMessages } from "@/lib/network/events";
import { canSend, charCount } from "@/lib/network/filters";
import { loadOlder, setOpenConversation, useThread, useTyping } from "@/lib/network/hooks";
import { adjustCounters, dayDistance, groupByDay, lastTheirs, nearBottom, type PendingMessage } from "@/lib/network/thread";
import type { Conversation, Counters, Message, Thread } from "@/lib/network/types";
import { BlockDialog, DeleteMessageDialog, RemoveDialog, ReportDialog } from "./dialogs";
import { Photo } from "./shared";
import s from "./network.module.css";

/** A small menu: opens under its button, closes with Escape or a click outside, and gives focus back. */
function PopMenu({ label, children }: { label: string; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector<HTMLElement>("button, a")?.focus();
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div className={s.menu}>
      <button ref={btn} type="button" className={s.iconbtn} aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <Icon name="menu" size="s" />
      </button>
      {open && <div ref={ref} id={id} role="menu" className={s.menupop}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

function Ticks({ m }: { m: Message }) {
  const { t } = useI18n();
  return (
    <span className={`${s.tick} ${m.read ? s.read : ""}`} title={m.read ? t("network.tickRead") : t("network.tickSent")}>
      <Icon name="check" size="s" />
      {m.read && <Icon name="check" size="s" />}
      <span className="sr-only" style={{ position: "absolute", inlineSize: 1, blockSize: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{m.read ? t("network.tickRead") : t("network.tickSent")}</span>
    </span>
  );
}

export function ChatPane({ conv, onBack, onGone }: { conv: Conversation; onBack: () => void; onGone: () => void }) {
  const { t, time, date } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useThread(conv.id);
  const typing = useTyping(conv.id);
  const items = useMemo(() => q.data?.items ?? [], [q.data]);
  const hasMore = q.data?.hasMore ?? false;
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [text, setText] = useState("");
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [newBelow, setNewBelow] = useState(false);
  const [dialog, setDialog] = useState<null | { kind: "report" | "block" | "remove" } | { kind: "reportMsg" | "delete"; id: number | string }>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const prev = useRef<{ first?: string; last?: string; height: number }>({ height: 0 });
  const lastTyping = useRef(0);
  const readUpto = useRef("");
  const person = conv.person;

  // The conversation on screen: its new messages arrive already read, and its unread dot goes.
  useEffect(() => {
    setOpenConversation(conv.id);
    return () => setOpenConversation(null);
  }, [conv.id]);
  useEffect(() => {
    if (window.matchMedia("(min-width: 861px)").matches) area.current?.focus();
  }, [conv.id]);

  const theirs = lastTheirs(items);
  useEffect(() => {
    if (!theirs || document.visibilityState === "hidden") return;
    const marker = String(theirs.id);
    if (readUpto.current === marker && conv.unread_count === 0) return;
    readUpto.current = marker;
    void netApi.read(conv.id, theirs.id).catch(() => undefined);
    const n = conv.unread_count;
    if (n > 0) {
      qc.setQueryData<{ results: Conversation[] }>(NETWORK_KEYS.conversations, (d) => (d ? { results: clearUnread(d.results, conv.id) } : d));
      qc.setQueryData<Counters>(NETWORK_KEYS.counters, (c) => (c ? adjustCounters(c, { unread: -n }) : c));
    }
  }, [theirs?.id, conv.unread_count, conv.id, qc, theirs]);

  // Scrolling: stay at the bottom while reading the newest; keep the place when older messages are added in front.
  useLayoutEffect(() => {
    const el = logRef.current;
    if (!el) return;
    const first = items.length ? String(items[0].id) : undefined;
    const lastItem = items[items.length - 1];
    const last = `${lastItem ? String(lastItem.id) : ""}|${pending.length}|${typing ? 1 : 0}`;
    const p = prev.current;
    if (p.last === undefined) el.scrollTop = el.scrollHeight;
    else if (first !== p.first && last === p.last) el.scrollTop += el.scrollHeight - p.height;
    else if (last !== p.last) {
      const mineNow = pending.length > 0 || !!lastItem?.mine;
      if (stick.current || mineNow) { el.scrollTop = el.scrollHeight; setNewBelow(false); }
      else if (lastItem && !lastItem.mine) setNewBelow(true);
    }
    prev.current = { first, last, height: el.scrollHeight };
  }, [items, pending.length, typing]);

  const older = async () => {
    if (loadingOlder || !hasMore) return;
    setLoadingOlder(true);
    try { await loadOlder(qc, conv.id); } catch (e) { toast(apiErrorText(e, t)); } finally { setLoadingOlder(false); }
  };
  const onScroll = () => {
    const el = logRef.current;
    if (!el) return;
    stick.current = nearBottom(el);
    if (stick.current) setNewBelow(false);
    if (el.scrollTop < 40 && hasMore && !loadingOlder) void older();
  };

  const deliver = async (key: string, body: string) => {
    try {
      const m = await netApi.send(conv.id, body);
      qc.setQueryData<Thread>(NETWORK_KEYS.thread(conv.id), (th) => ({ items: mergeMessages(th?.items ?? [], [m]), hasMore: th?.hasMore ?? false }));
      qc.setQueryData<{ results: Conversation[] }>(NETWORK_KEYS.conversations, (d) => (d ? { results: bumpConversation(d.results, conv.id, m, conv.id) ?? d.results } : d));
      setPending((cur) => cur.filter((x) => x.key !== key));
    } catch (e) {
      setPending((cur) => cur.map((x) => (x.key === key ? { ...x, failed: true } : x)));
      toast(apiErrorText(e, t));
    }
  };
  const submit = () => {
    if (!canSend(text)) return;
    const body = text.trim();
    const key = `p${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
    setPending((cur) => [...cur, { key, body, failed: false, at: new Date().toISOString() }]);
    setText("");
    stick.current = true;
    void deliver(key, body);
  };
  const retry = (p: PendingMessage) => {
    setPending((cur) => cur.map((x) => (x.key === p.key ? { ...x, failed: false } : x)));
    void deliver(p.key, p.body);
  };
  const onType = (v: string) => {
    setText(v);
    const now = Date.now();
    if (v.trim() && now - lastTyping.current >= 4000) {
      lastTyping.current = now;
      void netApi.typing(conv.id).catch(() => undefined);
    }
  };
  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const c = charCount(text);
  const groups = groupByDay(items);
  const dayLabel = (iso: string) => {
    const d = dayDistance(iso);
    return d === 0 ? t("network.today") : d === 1 ? t("network.yesterday") : date(iso, { day: "numeric", month: "long", year: "numeric" });
  };
  const sub = [person.title, person.company].filter(Boolean).join(" · ");
  const announce = typing ? t("network.typing", { name: person.name }) : "";

  return (
    <section className={s.chat} aria-label={t("network.chatAria", { name: person.name })}>
      <header className={s.chathead}>
        <button type="button" className={`${s.iconbtn} ${s.backbtn}`} aria-label={t("network.back")} onClick={onBack}><Icon name="chev" size="s" /></button>
        <Photo name={person.name} url={person.photo_url} size={40} />
        <div className={s.who}>
          <b dir="auto">{person.name}</b>
          {sub && <span dir="auto">{sub}</span>}
        </div>
        {person.slug && <Link className={`${s.btn} ${s.ghost} ${s.sm}`} href={`/c/${person.slug}`} target="_blank" rel="noopener noreferrer"><Icon name="arrow" size="s" />{t("network.viewCard")}</Link>}
        <PopMenu label={t("network.menu")}>
          {(close) => (
            <>
              <button type="button" role="menuitem" onClick={() => { close(); setDialog({ kind: "report" }); }}><Icon name="alert" size="s" />{t("network.report")}</button>
              <button type="button" role="menuitem" onClick={() => { close(); setDialog({ kind: "block" }); }}><Icon name="lock" size="s" />{t("network.block")}</button>
              <button type="button" role="menuitem" className={s.bad} onClick={() => { close(); setDialog({ kind: "remove" }); }}><Icon name="trash" size="s" />{t("network.removeConn")}</button>
            </>
          )}
        </PopMenu>
      </header>

      <div ref={logRef} className={s.log} role="log" aria-live="polite" aria-relevant="additions" aria-label={t("network.logAria")} onScroll={onScroll}>
        {q.isLoading && <div className={s.placeholder} role="status"><BrandDots size="m" hop /></div>}
        {hasMore && <button type="button" className={`${s.btn} ${s.ghost} ${s.sm} ${s.older}`} disabled={loadingOlder} onClick={() => void older()}>{loadingOlder ? t("network.loadingEarlier") : t("network.loadEarlier")}</button>}
        {groups.map((g) => (
          <div key={g.day} style={{ display: "contents" }}>
            <span className={s.sep}>{dayLabel(g.at)}</span>
            {g.items.map((m) => (
              <div key={String(m.id)} className={`${s.bubble} ${m.mine ? s.mine : s.theirs} ${m.deleted ? s.gone : ""}`}>
                <span className={s.btext} dir="auto">{m.deleted ? t("network.removedMsg") : m.body}</span>
                <span className={s.bmeta}>
                  <time dateTime={m.created_at}>{time(m.created_at)}</time>
                  {m.mine && !m.deleted && <Ticks m={m} />}
                </span>
                {!m.deleted && (
                  <span className={s.mact}>
                    <PopMenu label={t("network.msgActions")}>
                      {(close) => m.mine
                        ? <button type="button" role="menuitem" className={s.bad} onClick={() => { close(); setDialog({ kind: "delete", id: m.id }); }}><Icon name="trash" size="s" />{t("network.deleteMsg")}</button>
                        : <button type="button" role="menuitem" onClick={() => { close(); setDialog({ kind: "reportMsg", id: m.id }); }}><Icon name="alert" size="s" />{t("network.reportMessage")}</button>}
                    </PopMenu>
                  </span>
                )}
              </div>
            ))}
          </div>
        ))}
        {pending.map((p) => (
          <div key={p.key} className={`${s.bubble} ${s.mine} ${p.failed ? s.failed : ""}`}>
            <span className={s.btext} dir="auto">{p.body}</span>
            {p.failed ? (
              <span className={s.retry}>
                {t("network.notSent")}
                <button type="button" className={s.linkbtn} onClick={() => retry(p)}>{t("network.retry")}</button>
                <button type="button" className={s.linkbtn} onClick={() => setPending((cur) => cur.filter((x) => x.key !== p.key))}>{t("network.discard")}</button>
              </span>
            ) : <span className={s.bmeta}>{t("network.tickSending")}</span>}
          </div>
        ))}
        {typing && <div className={s.typing}><BrandDots size="s" hop />{t("network.typing", { name: person.name })}</div>}
        {newBelow && <button type="button" className={`${s.btn} ${s.sm} ${s.newbelow}`} onClick={() => { const el = logRef.current; if (el) el.scrollTop = el.scrollHeight; setNewBelow(false); }}><Icon name="down" size="s" />{t("network.newBelow")}</button>}
      </div>
      <span className="sr-only" role="status" aria-live="polite" style={{ position: "absolute", inlineSize: 1, blockSize: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{announce}</span>

      <form className={s.composer} onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className={s.line}>
          <textarea ref={area} rows={1} value={text} dir="auto" aria-label={t("network.composerLabel")} placeholder={t("network.composerPlaceholder")} onChange={(e) => onType(e.target.value)} onKeyDown={onKey} aria-describedby="net-composer-hint" />
          <button type="submit" className={s.btn} disabled={!canSend(text)} aria-label={t("network.send")}><Icon name="arrow" size="s" />{t("network.send")}</button>
        </div>
        <div className={s.hint} id="net-composer-hint">
          <span>{t("network.composerHint")}</span>
          {c.show && <span className={`${s.counter} ${c.over ? s.over : ""}`} aria-live="polite">{c.over ? t("network.charsOver", { n: -c.left }) : t("network.charsLeft", { n: c.left })}</span>}
        </div>
      </form>

      {dialog?.kind === "report" && <ReportDialog person={person} onClose={() => setDialog(null)} />}
      {dialog?.kind === "reportMsg" && <ReportDialog person={person} messageId={dialog.id} onClose={() => setDialog(null)} />}
      {dialog?.kind === "block" && <BlockDialog person={person} onClose={() => setDialog(null)} onDone={onGone} />}
      {dialog?.kind === "remove" && <RemoveDialog person={person} connectionId={conv.connection_id} onClose={() => setDialog(null)} onDone={onGone} />}
      {dialog?.kind === "delete" && <DeleteMessageDialog messageId={dialog.id} conversationId={conv.id} onClose={() => setDialog(null)} />}
    </section>
  );
}
