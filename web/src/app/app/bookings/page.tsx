"use client";

import { CommerceGate } from "@/components/commerce/CommerceGate";
import { StoreTabs } from "@/components/commerce/StoreTabs";
import { Icon } from "@/components/Icon";
import { useMemo, useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorBox, PageHead, SkeletonBlocks, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { ListFiltersBar } from "@/components/commerce/ListFilters";
import { EmptyState } from "@/components/guide/EmptyState";
import { BOOKING_TONE, BookingAgenda, BookingMonth, BookingSlot, startCursor } from "@/components/leads/BookingViews";
import { BookingHours } from "@/components/leads/BookingHours";
import { StatStrip } from "@/components/leads/StatStrip";
import { commerceApi, commerceKeys, type BookingRow } from "@/lib/api-commerce";
import { BOOKING_STATUS_NAME } from "@/lib/commerce/names";
import { BOOKING_STATUSES, NO_FILTERS, filterCount, listQuery, rangeProblem, type ListFilters } from "@/lib/commerce/orders";
import { useDebounced } from "@/lib/icons-client";
import { useCards } from "@/lib/hooks";
import { commerceCards } from "@/lib/card-order";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { bookingWhen } from "@/lib/commerce/orders";
import s from "@/components/leads/leads.module.css";

const PAGE = 50;
const COLS = "minmax(0,1.3fr) minmax(0,1.4fr) 150px";

type Next = "confirmed" | "cancelled" | "done";
type View = "agenda" | "month" | "list" | "hours";

function BookingsPageContent() {
  const { current, isManager, isCompany, user } = useWs();
  const { t, number } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [f, setF] = useState<ListFilters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  const [view, setView] = useState<View>("agenda");
  const [cursor, setCursor] = useState<{ y: number; m: number } | null>(null);
  const [day, setDay] = useState("");
  const dq = useDebounced(f.q.trim(), 300);
  const cards = useCards(current.id);

  const filters = useMemo(() => ({ ...f, q: dq }), [f, dq]);
  const bad = rangeProblem(f);
  // The bookings call has no free-text search: the box narrows the page already on screen.
  const query = listQuery({ ...filters, q: "" }, page, PAGE);
  const bookings = useQuery({ queryKey: commerceKeys.bookings(current.id, query), queryFn: () => commerceApi.bookings(current.id, query), enabled: !bad, placeholderData: (p) => p });
  const all = bookings.data?.results ?? [];
  const needle = dq.toLowerCase();
  const rows = needle ? all.filter((b) => [b.name, b.email, b.phone, b.note].some((v) => v.toLowerCase().includes(needle))) : all;
  const total = bookings.data?.count ?? 0;

  // How many bookings each status holds for the chosen card and dates: the number on every tile.
  const base: ListFilters = { ...NO_FILTERS, card: f.card, from: f.from, to: f.to };
  const counts = useQueries({
    queries: BOOKING_STATUSES.map((st) => {
      const q = listQuery({ ...base, status: st }, 1, 1);
      return { queryKey: ["bookings", current.id, "count", st, q], queryFn: () => commerceApi.bookings(current.id, q), enabled: !bad, staleTime: 30_000 };
    }),
  });
  const countOf = (i: number) => counts[i]?.data?.count ?? 0;
  const sum = BOOKING_STATUSES.reduce((a, _, i) => a + countOf(i), 0);

  const update = useMutation({
    mutationFn: (v: { id: string; status: Next }) => commerceApi.updateBooking(current.id, v.id, v.status),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["bookings", current.id] }),
    onError: (e) => toast(apiErrorText(e, t, "commerce.bookingUpdateFailed")),
  });

  function change(next: ListFilters) {
    setF(next);
    setPage(1);
    setDay("");
  }
  const cur = cursor ?? startCursor(all);
  const move = (delta: number) => {
    const d = new Date(Date.UTC(cur.y, cur.m + delta, 1));
    setCursor({ y: d.getUTCFullYear(), m: d.getUTCMonth() });
    setDay("");
  };

  const filtered = filterCount(f) > 0;
  const shown: BookingRow[] = view === "month" && day ? rows.filter((b) => bookingWhen(b).startsWith(day)) : rows;
  return (
    <div className="view">
      <PageHead title={t("commerce.bookingsTitle")} sub={isManager && isCompany ? t("commerce.bookingsSubCompany") : t("commerce.bookingsSub")} />
      <StoreTabs />

      {view !== "hours" && <StatStrip
        label={t("commerce.statsAria")}
        stats={BOOKING_STATUSES.map((st, i) => ({
          key: st,
          label: t(BOOKING_STATUS_NAME[st]),
          value: countOf(i),
          tone: BOOKING_TONE[st],
          share: sum > 0 ? (countOf(i) / sum) * 100 : 0,
          pressed: f.status === st,
          onClick: () => change({ ...f, status: f.status === st ? "" : st }),
        }))}
      />}

      {view !== "hours" && <ListFiltersBar
        value={f}
        onChange={change}
        searchLabel={t("commerce.bookingsSearch")}
        statuses={BOOKING_STATUSES.map((x) => ({ id: x, name: t(BOOKING_STATUS_NAME[x]) }))}
        cards={commerceCards(cards.data ?? [], user.id, isManager).map((c) => ({ id: c.id, name: c.is_company ? t("cards.companyCardPill") : c.name }))}
      />}

      <div className={s.viewRow}>
        <div className="seg" role="group" aria-label={t("commerce.viewAria")}>
          <button type="button" aria-pressed={view === "agenda"} onClick={() => setView("agenda")}>{t("commerce.viewAgenda")}</button>
          <button type="button" aria-pressed={view === "month"} onClick={() => setView("month")}>{t("commerce.viewMonth")}</button>
          <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>{t("commerce.viewList")}</button>
          <button type="button" aria-pressed={view === "hours"} onClick={() => setView("hours")}>{t("commerce.viewHours")}</button>
        </div>
        {view !== "hours" && <span className="hint">{t("commerce.nBookings", { n: total })}</span>}
      </div>

      {view === "hours" && <BookingHours cards={commerceCards(cards.data ?? [], user.id, isManager).map((c) => ({ id: c.id, name: c.is_company ? t("cards.companyCardPill") : c.name }))} />}

      {view === "month" && <BookingMonth rows={rows} cursor={cur} onMove={move} selected={day} onSelect={setDay} />}

      {view !== "hours" && <div className={view === "list" ? "panel card" : undefined}>
        {view === "list" && (
          <div className="trow h" style={{ ["--cols" as string]: COLS }}>
            <span>{t("commerce.colWhen")}</span><span className="hide-sm">{t("commerce.colGuest")}</span><span>{t("commerce.filterStatus")}</span>
          </div>
        )}
        {bookings.isLoading ? (
          <SkeletonBlocks rows={4} />
        ) : bookings.error ? (
          <ErrorBox error={bookings.error} onRetry={() => void bookings.refetch()} />
        ) : shown.length === 0 ? (
          <EmptyState title={filtered || needle ? t("commerce.bookingsNoMatch") : t("commerce.bookingsEmpty")} helpSlug={filtered || needle ? undefined : "book-a-meeting"} action={filtered || needle ? undefined : <button type="button" className="btn sm" onClick={() => setView("hours")}><Icon name="clock" size="s" />{t("commerce.bookingsEmptyAction")}</button>}>{filtered || needle ? t("commerce.bookingsNoMatchText") : t("commerce.bookingsEmptyText")}</EmptyState>
        ) : view === "list" ? (
          shown.map((b) => <BookingLine key={b.id} b={b} busy={update.isPending} onStatus={(status) => update.mutate({ id: b.id, status })} />)
        ) : (
          <BookingAgenda rows={shown} busy={update.isPending} onStatus={(id, status) => update.mutate({ id, status })} />
        )}
        {total > PAGE && (
          <div className="row" style={{ justifyContent: "space-between", marginBlockStart: 12 }}>
            <span className="hint">{t("contacts.pageRange", { from: number((page - 1) * PAGE + 1), to: number(Math.min(total, page * PAGE)), total: number(total) })}</span>
            <div className="row">
              <button type="button" className="btn ghost sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t("common.previous")}</button>
              <button type="button" className="btn ghost sm" disabled={page * PAGE >= total} onClick={() => setPage((p) => p + 1)}>{t("common.next")}</button>
            </div>
          </div>
        )}
      </div>}
    </div>
  );
}

/** The plain list line, kept for people who prefer the table: the same slot, laid out as a row. */
function BookingLine({ b, busy, onStatus }: { b: BookingRow; busy: boolean; onStatus: (s: Next) => void }) {
  return <BookingSlot b={b} busy={busy} onStatus={onStatus} />;
}

export default function BookingsPage() {
  return (
    <CommerceGate what="bookings">
      <BookingsPageContent />
    </CommerceGate>
  );
}
