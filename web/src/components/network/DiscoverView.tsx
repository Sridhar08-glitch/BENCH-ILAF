"use client";

// Discover: trending, new and all people, with filters, a card per person and a side sheet with the real public card.
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { BrandDots } from "@/components/app/BrandDots";
import { ErrorBox, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { Icon } from "@/components/Icon";
import { countryName, countryOptions } from "@/lib/countries";
import { useWorkspaceDetail } from "@/lib/hooks";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { useDebounced } from "@/lib/icons-client";
import { netApi } from "@/lib/network/api";
import { NETWORK_KEYS } from "@/lib/network/events";
import { DEFAULT_QUERY, NOTE_MAX, charCount, connectAction, queryToSearch, searchToQuery, trendingRank } from "@/lib/network/filters";
import { useDiscover } from "@/lib/network/hooks";
import { findConnection, flattenPages, networkHref, patchConnected, stateAfterConnect } from "@/lib/network/people";
import { INDUSTRIES, type ConnectedState, type DiscoverPage, type DiscoverPeriod, type DiscoverPerson, type DiscoverQuery, type DiscoverTab } from "@/lib/network/types";
import { Dialog, INDUSTRY_KEYS, NetworkGate, Photo, SubNav } from "./shared";
import s from "./network.module.css";

const TABS: { id: DiscoverTab; key: "network.tabTrending" | "network.tabNew" | "network.tabAll" }[] = [
  { id: "trending", key: "network.tabTrending" },
  { id: "new", key: "network.tabNew" },
  { id: "all", key: "network.tabAll" },
];

/** The actions of a person card: connect with a note, cancel a request, or go to the request or the chat. */
function useConnectActions() {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const router = useRouter();
  const setState = (cardId: string, state: ConnectedState) =>
    qc.setQueriesData<{ pages: DiscoverPage[] }>({ queryKey: NETWORK_KEYS.discover }, (d) => patchConnected(d, cardId, state));
  return {
    async connect(p: DiscoverPerson, note: string): Promise<boolean> {
      try {
        const r = await netApi.connect(p.card_id, note.trim() || undefined);
        const next = stateAfterConnect(r.status);
        setState(p.card_id, next);
        void qc.invalidateQueries({ queryKey: ["network", "connections"] });
        if (next === "connected") void qc.invalidateQueries({ queryKey: NETWORK_KEYS.conversations });
        toast(next === "connected" ? t("network.connectedNow", { name: p.name }) : t("network.requestDone", { name: p.name }));
        return true;
      } catch (e) {
        toast(apiErrorText(e, t));
        return false;
      }
    },
    async cancel(p: DiscoverPerson): Promise<void> {
      try {
        const list = await netApi.connections("pending_out");
        const c = findConnection(list.results, p);
        if (c) await netApi.cancel(c.id);
        setState(p.card_id, "none");
        void qc.invalidateQueries({ queryKey: ["network", "connections"] });
        toast(t("network.cancelled"));
      } catch (e) {
        toast(apiErrorText(e, t));
      }
    },
    go(p: DiscoverPerson, state: ConnectedState) {
      const href = networkHref(state);
      router.push(state === "connected" && p.slug ? `${href}&with=${encodeURIComponent(p.slug)}` : href);
    },
  };
}

function ConnectDialog({ person, onClose, onSend }: { person: DiscoverPerson; onClose: () => void; onSend: (note: string) => Promise<boolean> }) {
  const { t } = useI18n();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const c = charCount(note, NOTE_MAX);
  return (
    <Dialog title={t("network.connectTitle", { name: person.name })} onClose={onClose}>
      <label className={s.field}>
        {t("network.connectNote")}
        <textarea data-autofocus rows={4} value={note} maxLength={NOTE_MAX} dir="auto" placeholder={t("network.connectNotePlaceholder")} onChange={(e) => setNote(e.target.value)} />
        <span className={`${s.counter} ${c.over ? s.over : ""}`} aria-live="off">{t("network.noteCount", { n: c.used, max: NOTE_MAX })}</span>
      </label>
      <div className={s.actions}>
        <button type="button" className={`${s.btn} ${s.ghost}`} onClick={onClose}>{t("common.cancel")}</button>
        <button
          type="button" className={s.btn} disabled={busy || c.over}
          onClick={async () => { setBusy(true); const ok = await onSend(note); setBusy(false); if (ok) onClose(); }}
        >{t("network.sendRequest")}</button>
      </div>
    </Dialog>
  );
}

/** The primary button of a person card, following the state of the connection. */
function ConnectButton({ person, onAsk, a, full }: { person: DiscoverPerson; onAsk: () => void; a: ReturnType<typeof useConnectActions>; full?: boolean }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const cls = `${s.btn} ${full ? s.block : ""}`;
  switch (connectAction(person.connected)) {
    case "cancel":
      return (
        <>
          <span className={s.where} role="status"><Icon name="check" size="s" />{t("network.requestSent")}</span>
          <button type="button" className={`${s.btn} ${s.ghost} ${s.sm}`} disabled={busy} onClick={async () => { setBusy(true); await a.cancel(person); setBusy(false); }}>{t("network.cancelRequest")}</button>
        </>
      );
    case "respond":
      return <button type="button" className={cls} onClick={() => a.go(person, "pending_in")}>{t("network.respond")}</button>;
    case "message":
      return <button type="button" className={cls} onClick={() => a.go(person, "connected")}><Icon name="chat" size="s" />{t("network.message")}</button>;
    default:
      return <button type="button" className={cls} onClick={onAsk}><Icon name="adduser" size="s" />{t("network.connect")}</button>;
  }
}

function PersonCard({ person, onOpen, onAsk, a }: { person: DiscoverPerson; onOpen: () => void; onAsk: () => void; a: ReturnType<typeof useConnectActions> }) {
  const { t, locale } = useI18n();
  const rank = trendingRank(person.trending_rank);
  const place = [person.city, person.country ? countryName(person.country, locale) : ""].filter(Boolean).join(", ");
  const sub = [person.title, person.company].filter(Boolean).join(" · ");
  return (
    <li className={s.pcard}>
      {rank !== null && <span className={s.rank}><Icon name="star" size="s" />{t("network.trendingBadge", { n: rank })}</span>}
      <button type="button" className={s.open} aria-label={t("network.openPerson", { name: person.name })} onClick={onOpen}>
        <Photo name={person.name} url={person.photo_url} />
        <span className={s.pname} dir="auto">{person.name}</span>
        {sub && <span className={s.pmeta} dir="auto">{sub}</span>}
        {person.headline && <span className={s.headline} dir="auto">{person.headline}</span>}
        {person.tags.length > 0 && <span className={s.tags}>{person.tags.map((x) => <span key={x} className={s.tag} dir="auto">{x}</span>)}</span>}
        {place && <span className={s.where}><Icon name="pin" size="s" /><bdi>{place}</bdi></span>}
      </button>
      <div className={s.act}><ConnectButton person={person} onAsk={onAsk} a={a} /></div>
    </li>
  );
}

function PreviewSheet({ person, onClose, onAsk, a }: { person: DiscoverPerson; onClose: () => void; onAsk: () => void; a: ReturnType<typeof useConnectActions> }) {
  const { t } = useI18n();
  return (
    <Dialog sheet onClose={onClose} label={t("network.sheetAria", { name: person.name })}>
      <div className={s.sheethead}>
        <h2 dir="auto">{person.name}</h2>
        <a className={`${s.btn} ${s.ghost} ${s.sm}`} href={person.public_url} target="_blank" rel="noopener noreferrer"><Icon name="arrow" size="s" />{t("network.viewCard")}</a>
        <button type="button" className={s.iconbtn} aria-label={t("common.close")} onClick={onClose}><Icon name="x2" size="s" /></button>
      </div>
      <div className={s.frame}>
        <iframe src={person.public_url} title={t("network.frameTitle", { name: person.name })} loading="lazy" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" />
      </div>
      <div className={s.sheetfoot}><ConnectButton person={person} onAsk={onAsk} a={a} full /></div>
    </Dialog>
  );
}

function Screen() {
  const { t, locale } = useI18n();
  const { current } = useWs();
  const params = useSearchParams();
  const [query, setQuery] = useState<DiscoverQuery>(() => searchToQuery(params));
  const [qText, setQText] = useState(query.q);
  const [cityText, setCityText] = useState(query.city);
  const dq = useDebounced(qText, 300);
  const dcity = useDebounced(cityText, 300);
  useEffect(() => { setQuery((cur) => (cur.q === dq && cur.city === dcity ? cur : { ...cur, q: dq, city: dcity })); }, [dq, dcity]);
  // The filters live in the address, so a view can be reloaded or shared. replaceState keeps the page from re-rendering.
  useEffect(() => {
    const search = queryToSearch(query);
    window.history.replaceState(null, "", search ? `?${search}` : window.location.pathname);
  }, [query]);

  const list = useDiscover(query);
  const people = useMemo(() => flattenPages(list.data?.pages), [list.data]);
  const total = list.data?.pages[0]?.total ?? 0;
  const countries = useMemo(() => countryOptions(locale), [locale]);
  const detail = useWorkspaceDetail(current.kind === "company" ? current.id : "");
  const employeeOff = current.kind === "company" && detail.data?.network_discover === false;
  const a = useConnectActions();
  const [open, setOpen] = useState<DiscoverPerson | null>(null);
  const [asking, setAsking] = useState<DiscoverPerson | null>(null);
  // The sheet and the dialog show the freshest copy of the person (the list is patched after Connect).
  const fresh = (p: DiscoverPerson | null) => (p ? people.find((x) => x.card_id === p.card_id) ?? p : null);
  const filtered = !!(query.industry || query.city || query.country || query.q);
  const set = (patch: Partial<DiscoverQuery>) => setQuery((cur) => ({ ...cur, ...patch }));
  const clear = () => { setQText(""); setCityText(""); setQuery({ ...DEFAULT_QUERY, tab: query.tab, period: query.period }); };

  return (
    <div className={s.wrap}>
      <div className={s.head}>
        <h1><BrandDots size="s" />{t("network.discoverTitle")}</h1>
        <p>{t("network.discoverSub")}</p>
      </div>
      <SubNav />

      <div className={s.bar}>
        <div className="seg" role="group" aria-label={t("network.tabsAria")}>
          {TABS.map((x) => <button key={x.id} type="button" aria-pressed={query.tab === x.id} onClick={() => set({ tab: x.id })}>{t(x.key)}</button>)}
        </div>
        {query.tab === "trending" && (
          <div className="seg" role="group" aria-label={t("network.periodAria")}>
            {(["week", "month"] as DiscoverPeriod[]).map((p) => <button key={p} type="button" aria-pressed={query.period === p} onClick={() => set({ period: p })}>{p === "week" ? t("network.period7") : t("network.period30")}</button>)}
          </div>
        )}
      </div>

      <div className={s.search} role="search">
        <Icon name="search" size="s" />
        <input type="search" dir="auto" value={qText} aria-label={t("network.searchLabel")} placeholder={t("network.searchPlaceholder")} onChange={(e) => setQText(e.target.value)} />
      </div>

      <div className={s.chipsrow} role="group" aria-label={t("network.industryChips")}>
        <button type="button" className={s.chipb} aria-pressed={!query.industry} onClick={() => set({ industry: "" })}>{t("network.industryAll")}</button>
        {INDUSTRIES.map((i) => <button key={i} type="button" className={s.chipb} aria-pressed={query.industry === i} onClick={() => set({ industry: query.industry === i ? "" : i })}>{t(INDUSTRY_KEYS[i])}</button>)}
      </div>

      <div className={s.filters}>
        <label>{t("network.cityLabel")}<input type="text" dir="auto" value={cityText} placeholder={t("network.cityPlaceholder")} onChange={(e) => setCityText(e.target.value)} /></label>
        <label>{t("network.countryLabel")}
          <select value={query.country} onChange={(e) => set({ country: e.target.value })}>
            <option value="">{t("network.countryAll")}</option>
            {countries.map((o) => <option key={o.code} value={o.code}>{o.name}</option>)}
          </select>
        </label>
        {filtered && <button type="button" className={`${s.btn} ${s.ghost} ${s.sm}`} onClick={clear}>{t("network.clearFilters")}</button>}
      </div>

      {employeeOff && <div className={s.note} role="note"><Icon name="lock" size="s" />{t("network.employeeOff")}</div>}

      {list.isLoading ? (
        <div className={s.empty} role="status" aria-live="polite"><BrandDots size="m" hop /><span>{t("network.loadingPeople")}</span></div>
      ) : list.error ? (
        <ErrorBox error={list.error} onRetry={() => void list.refetch()} />
      ) : people.length === 0 ? (
        <div className={s.empty}>
          <BrandDots size="l" />
          <b>{t("network.emptyTitle")}</b>
          <span>{t("network.emptyText")}</span>
          {filtered && <button type="button" className={`${s.btn} ${s.ghost}`} onClick={clear}>{t("network.clearFilters")}</button>}
        </div>
      ) : (
        <>
          <p className={s.count} role="status">{t("network.resultsCount", { n: total })}</p>
          <ul className={s.grid} style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {people.map((p) => <PersonCard key={p.card_id} person={p} a={a} onOpen={() => setOpen(p)} onAsk={() => setAsking(p)} />)}
          </ul>
          {list.hasNextPage && (
            <div className={s.more}>
              <button type="button" className={`${s.btn} ${s.ghost}`} disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                {list.isFetchingNextPage ? t("network.loadingMore") : t("network.showMore")}
              </button>
            </div>
          )}
        </>
      )}

      {open && <PreviewSheet person={fresh(open) as DiscoverPerson} a={a} onClose={() => setOpen(null)} onAsk={() => setAsking(open)} />}
      {asking && <ConnectDialog person={fresh(asking) as DiscoverPerson} onClose={() => setAsking(null)} onSend={(note) => a.connect(asking, note)} />}
    </div>
  );
}

export function DiscoverView() {
  return (
    <NetworkGate>
      <Screen />
    </NetworkGate>
  );
}
