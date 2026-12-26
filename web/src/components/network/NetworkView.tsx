"use client";

// My network: Messages (conversations, chat, person), Requests (incoming, outgoing) and Connections.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { BrandDots } from "@/components/app/BrandDots";
import { ErrorBox, useToast } from "@/components/app/ui";
import { Icon } from "@/components/Icon";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { netApi } from "@/lib/network/api";
import { NETWORK_KEYS } from "@/lib/network/events";
import { useConnections, useConversations, useCounters } from "@/lib/network/hooks";
import { adjustCounters } from "@/lib/network/thread";
import type { Connection, Conversation, Counters } from "@/lib/network/types";
import { ChatPane } from "./ChatPane";
import { RemoveDialog } from "./dialogs";
import { ProposeDialog } from "@/components/partnerships/ProposeDialog";
import { NetworkGate, Photo } from "./shared";
import { NetworkTabs } from "./NetworkTabs";
import s from "./network.module.css";

type Tab = "messages" | "requests" | "connections";
const TABS: Tab[] = ["messages", "requests", "connections"];

function Loading({ label }: { label: string }) {
  return <div className={s.placeholder} role="status" aria-live="polite"><BrandDots size="m" hop /><span className="sr-only" style={{ position: "absolute", inlineSize: 1, blockSize: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{label}</span></div>;
}

function ConversationRow({ c, current, onPick }: { c: Conversation; current: boolean; onPick: () => void }) {
  const { t, time, date } = useI18n();
  const last = c.last_message;
  const unread = c.unread_count > 0;
  const preview = last ? (last.body_preview ? `${last.mine ? t("network.you") : ""}${last.body_preview}` : t("network.removedMsg")) : "";
  const stamp = c.last_message_at ? (new Date(c.last_message_at).toDateString() === new Date().toDateString() ? time(c.last_message_at) : date(c.last_message_at, { day: "numeric", month: "short" })) : "";
  return (
    <button type="button" className={s.row} aria-current={current ? "true" : undefined} onClick={onPick}>
      <Photo name={c.person.name} url={c.person.photo_url} />
      <span className={`${s.rowtxt} ${unread ? s.unread : ""}`}>
        <b dir="auto">{c.person.name}</b>
        <span dir="auto">{preview}</span>
      </span>
      {stamp && <span className={s.rowtime}>{stamp}</span>}
      {unread && <span className={s.udot} role="img" aria-label={t("network.unreadDot")} />}
    </button>
  );
}

function MessagesTab({ withSlug }: { withSlug: string | null }) {
  const { t } = useI18n();
  const q = useConversations();
  const list = useMemo(() => q.data?.results ?? [], [q.data]);
  const [sel, setSel] = useState<string | null>(null);
  const current = list.find((c) => c.id === sel) ?? null;

  // A link from Discover names the person to talk to; on a wide screen the newest chat opens by itself.
  useEffect(() => {
    if (sel || list.length === 0) return;
    const named = withSlug ? list.find((c) => c.person.slug === withSlug) : undefined;
    if (named) setSel(named.id);
    else if (window.matchMedia("(min-width: 861px)").matches) setSel(list[0].id);
  }, [list, sel, withSlug]);
  // The open chat disappears from the list (removed or blocked): go back to the list.
  useEffect(() => {
    if (sel && q.isSuccess && !list.some((c) => c.id === sel)) setSel(null);
  }, [list, sel, q.isSuccess]);

  if (q.isLoading) return <Loading label={t("network.loadingPeople")} />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  if (list.length === 0) {
    return (
      <div className={s.empty}>
        <BrandDots size="l" />
        <b>{t("network.noConvTitle")}</b>
        <span>{t("network.noConvText")}</span>
        <Link className={s.btn} href="/app/discover"><Icon name="search" size="s" />{t("network.goDiscover")}</Link>
      </div>
    );
  }
  return (
    <div className={`${s.panes} ${current ? s.three : ""}`} data-open={current ? "true" : "false"}>
      <div className={s.list} role="list" aria-label={t("network.convListAria")}>
        {list.map((c) => <div role="listitem" key={c.id} style={{ display: "contents" }}><ConversationRow c={c} current={c.id === sel} onPick={() => setSel(c.id)} /></div>)}
      </div>
      {current ? (
        <ChatPane key={current.id} conv={current} onBack={() => setSel(null)} onGone={() => setSel(null)} />
      ) : (
        <div className={s.placeholder}>{t("network.pickConv")}</div>
      )}
      {current && (
        <aside className={s.info} aria-label={current.person.name}>
          <Photo name={current.person.name} url={current.person.photo_url} />
          <b dir="auto">{current.person.name}</b>
          {current.person.title && <span className={s.pmeta} dir="auto">{current.person.title}</span>}
          {current.person.company && <span className={s.pmeta} dir="auto">{current.person.company}</span>}
          {current.person.slug && <Link className={`${s.btn} ${s.ghost} ${s.sm}`} href={`/c/${current.person.slug}`} target="_blank" rel="noopener noreferrer"><Icon name="arrow" size="s" />{t("network.viewCard")}</Link>}
        </aside>
      )}
    </div>
  );
}

function useRefreshAfter() {
  const qc = useQueryClient();
  const { t } = useI18n();
  const toast = useToast();
  return async (run: () => Promise<unknown>, done: string, pendingDelta = 0) => {
    try {
      await run();
      if (pendingDelta) qc.setQueryData<Counters>(NETWORK_KEYS.counters, (c) => (c ? adjustCounters(c, { pending: pendingDelta }) : c));
      void qc.invalidateQueries({ queryKey: ["network", "connections"] });
      void qc.invalidateQueries({ queryKey: NETWORK_KEYS.conversations });
      void qc.invalidateQueries({ queryKey: NETWORK_KEYS.discover });
      toast(done);
    } catch (e) {
      toast(apiErrorText(e, t));
    }
  };
}

function RequestRow({ c, children }: { c: Connection; children: React.ReactNode }) {
  const { t, date } = useI18n();
  const sub = [c.person.title, c.person.company].filter(Boolean).join(" · ");
  return (
    <li className={s.rq} style={{ listStyle: "none" }}>
      <Photo name={c.person.name} url={c.person.photo_url} />
      <span className={s.rowtxt}>
        <b dir="auto">{c.person.name}</b>
        {sub && <span dir="auto">{sub}</span>}
        {c.message && <span dir="auto">&ldquo;{c.message}&rdquo;</span>}
        <span>{t("network.sentOn", { date: date(c.created_at) })}</span>
      </span>
      <span className={s.rqact}>{children}</span>
    </li>
  );
}

function RequestsTab() {
  const { t } = useI18n();
  const inc = useConnections("pending_in");
  const out = useConnections("pending_out");
  const act = useRefreshAfter();
  const [busy, setBusy] = useState("");
  const go = async (id: string, run: () => Promise<unknown>, done: string, delta: number) => { setBusy(id); await act(run, done, delta); setBusy(""); };
  const block = (q: typeof inc, title: string, none: string, row: (c: Connection) => React.ReactNode) => (
    <section className={s.stack} aria-label={title}>
      <h2>{title}</h2>
      {q.isLoading ? <Loading label={title} /> : q.error ? <ErrorBox error={q.error} onRetry={() => void q.refetch()} /> : (q.data?.results.length ?? 0) === 0 ? <p className={s.none}>{none}</p> : <ul style={{ margin: 0, padding: 0 }}>{q.data?.results.map(row)}</ul>}
    </section>
  );
  return (
    <div className={`${s.wrap} ${s.narrow}`}>
      {block(inc, t("network.incomingTitle"), t("network.noIncoming"), (c) => (
        <RequestRow key={c.id} c={c}>
          <button type="button" className={`${s.btn} ${s.sm}`} disabled={busy === c.id} onClick={() => void go(c.id, () => netApi.accept(c.id), t("network.connectedNow", { name: c.person.name }), -1)}>{t("network.accept")}</button>
          <button type="button" className={`${s.btn} ${s.ghost} ${s.sm}`} disabled={busy === c.id} onClick={() => void go(c.id, () => netApi.decline(c.id), t("network.declined"), -1)}>{t("network.decline")}</button>
        </RequestRow>
      ))}
      {block(out, t("network.outgoingTitle"), t("network.noOutgoing"), (c) => (
        <RequestRow key={c.id} c={c}>
          <button type="button" className={`${s.btn} ${s.ghost} ${s.sm}`} disabled={busy === c.id} onClick={() => void go(c.id, () => netApi.cancel(c.id), t("network.cancelled"), 0)}>{t("network.cancelRequest")}</button>
        </RequestRow>
      ))}
    </div>
  );
}

function ConnectionsTab({ onChat }: { onChat: (slug: string | null) => void }) {
  const { t, date } = useI18n();
  const q = useConnections("accepted");
  const [removing, setRemoving] = useState<Connection | null>(null);
  const [proposing, setProposing] = useState<Connection | null>(null);
  return (
    <div className={`${s.wrap} ${s.narrow}`}>
      <section className={s.stack} aria-label={t("network.connectionsTitle")}>
        <h2>{t("network.connectionsTitle")}</h2>
        {q.isLoading ? <Loading label={t("network.connectionsTitle")} /> : q.error ? <ErrorBox error={q.error} onRetry={() => void q.refetch()} /> : (q.data?.results.length ?? 0) === 0 ? (
          <div className={s.empty}><span>{t("network.noConnections")}</span><Link className={s.btn} href="/app/discover">{t("network.goDiscover")}</Link></div>
        ) : (
          <ul style={{ margin: 0, padding: 0 }}>
            {q.data?.results.map((c) => (
              <li key={c.id} className={s.rq} style={{ listStyle: "none" }}>
                <Photo name={c.person.name} url={c.person.photo_url} />
                <span className={s.rowtxt}>
                  <b dir="auto">{c.person.name}</b>
                  <span dir="auto">{[c.person.title, c.person.company].filter(Boolean).join(" · ")}</span>
                  <span>{t("network.connectedOn", { date: date(c.responded_at ?? c.created_at) })}</span>
                </span>
                <span className={s.rqact}>
                  <button type="button" className={`${s.btn} ${s.sm}`} onClick={() => onChat(c.person.slug)}><Icon name="chat" size="s" />{t("network.message")}</button>
                  <button type="button" className={`${s.btn} ${s.ghost} ${s.sm}`} onClick={() => setProposing(c)}>{t("network.ptProposeShort")}</button>
                  <button type="button" className={`${s.btn} ${s.ghost} ${s.sm}`} onClick={() => setRemoving(c)}>{t("network.removeConn")}</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {removing && <RemoveDialog person={removing.person} connectionId={removing.id} onClose={() => setRemoving(null)} />}
      {proposing && <ProposeDialog toUserId={proposing.person.user_id} onClose={() => setProposing(null)} />}
    </div>
  );
}

function Screen() {
  const { t } = useI18n();
  const params = useSearchParams();
  const first = params.get("tab") as Tab | null;
  const [tab, setTab] = useState<Tab>(first && TABS.includes(first) ? first : "messages");
  const [withSlug, setWithSlug] = useState<string | null>(params.get("with"));
  const counters = useCounters();
  const pick = (next: Tab) => {
    setTab(next);
    window.history.replaceState(null, "", next === "messages" ? window.location.pathname : `?tab=${next}`);
  };
  const label: Record<Tab, string> = { messages: t("network.tabMessages"), requests: t("network.tabRequests"), connections: t("network.tabConnections") };
  const pip: Record<Tab, number> = { messages: counters.unread_total, requests: counters.pending_requests, connections: 0 };
  return (
    <div className={s.wrap}>
      <div className={s.head}>
        <h1><BrandDots size="s" />{t("network.mineTitle")}</h1>
        <p>{t("network.mineSub")}</p>
      </div>
      <NetworkTabs />
      <div className={s.tabs}>
        <div className="seg" role="group" aria-label={t("network.sectionsAria")}>
          {TABS.map((x) => (
            <button key={x} type="button" aria-pressed={tab === x} onClick={() => pick(x)}>
              {label[x]}
              {pip[x] > 0 && <span className={s.pip} aria-hidden="true">{pip[x] > 99 ? "99+" : pip[x]}</span>}
            </button>
          ))}
        </div>
      </div>
      {tab === "messages" && <MessagesTab withSlug={withSlug} />}
      {tab === "requests" && <RequestsTab />}
      {tab === "connections" && <ConnectionsTab onChat={(slug) => { setWithSlug(slug); pick("messages"); }} />}
    </div>
  );
}

export function NetworkView() {
  return (
    <NetworkGate>
      <Screen />
    </NetworkGate>
  );
}
