"use client";

// Bookings in the redesigned look: the agenda (days with their time slots) and the month calendar built from the same bookings.
import { useMemo } from "react";
import { Icon } from "@/components/Icon";
import type { BookingRow, BookingStatus } from "@/lib/api-commerce";
import { BOOKING_STATUS_NAME } from "@/lib/commerce/names";
import { bookingWhen, nextBookingStatuses } from "@/lib/commerce/orders";
import { useI18n } from "@/lib/i18n/client";
import { bookingDays, clockOf, countByDay, dayKey, monthGrid } from "@/lib/leads/view";
import { TONE, type Tone } from "./StatStrip";
import s from "./leads.module.css";

export const BOOKING_TONE: Record<BookingStatus, Tone> = { requested: "orange", confirmed: "blue", done: "green", cancelled: "red" };
type Next = "confirmed" | "cancelled" | "done";

/** Today as YYYY-MM-DD in the viewer's own clock. */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** One booking: the time, who booked and how to reach them, and the status control (same rules as before). */
export function BookingSlot({ b, busy, onStatus, index = 0 }: { b: BookingRow; busy: boolean; onStatus: (s: Next) => void; index?: number }) {
  const { t } = useI18n();
  const next = nextBookingStatuses(b.status) as Next[];
  const digits = b.phone.replace(/\D/g, "");
  const when = bookingWhen(b);
  return (
    <div className={`${s.slot} ${TONE[BOOKING_TONE[b.status]]}`} style={{ animationDelay: `${Math.min(index, 8) * 0.04}s` }}>
      <span className={s.time}>{clockOf(when) || "-"}</span>
      <div style={{ minWidth: 0 }}>
        <b dir="auto">{b.name}</b>
        <div className="hint"><bdi>{b.card_name}</bdi></div>
        <div className="row" style={{ gap: 10, flexWrap: "wrap", fontSize: 13 }}>
          <a className="ltr" href={`mailto:${b.email}`}>{b.email}</a>
          {b.phone && <a className="ltr" href={`tel:${b.phone}`}>{b.phone}</a>}
          {digits && <a href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer">{t("commerce.whatsappThem")}</a>}
        </div>
        {b.note && <div className="hint" dir="auto">{t("contacts.quoted", { text: b.note })}</div>}
      </div>
      <select value={b.status} disabled={busy || next.length === 0} onChange={(e) => onStatus(e.target.value as Next)} aria-label={t("commerce.bookingStatusFor", { name: b.name })}>
        <option value={b.status}>{t(BOOKING_STATUS_NAME[b.status])}</option>
        {next.map((x) => <option key={x} value={x}>{t(BOOKING_STATUS_NAME[x])}</option>)}
      </select>
    </div>
  );
}

/** The bookings of the page grouped by day, each day with its slots. `only` limits it to one day (picked on the month calendar). */
export function BookingAgenda({ rows, only, busy, onStatus }: { rows: BookingRow[]; only?: string; busy: boolean; onStatus: (id: string, s: Next) => void }) {
  const { t, date } = useI18n();
  const days = useMemo(() => bookingDays(rows).filter((d) => !only || d.day === only), [rows, only]);
  const now = today();
  return (
    <div className={s.agenda}>
      {days.map((d) => (
        <section key={d.day} className={s.day} aria-label={d.day}>
          <div className={s.dayHead}>
            <b>{date(new Date(`${d.day}T12:00:00`), { weekday: "long", day: "numeric", month: "long" })}</b>
            {d.day === now && <span className={s.today}>{t("commerce.today")}</span>}
            <em>{t("commerce.nBookings", { n: d.rows.length })}</em>
          </div>
          {d.rows.map((b, i) => <BookingSlot key={b.id} b={b} index={i} busy={busy} onStatus={(st) => onStatus(b.id, st)} />)}
        </section>
      ))}
    </div>
  );
}

/** A month calendar: a dot per booking on its day (up to five), today outlined, a day can be picked to show only its bookings. */
export function BookingMonth({ rows, cursor, onMove, selected, onSelect }: {
  rows: BookingRow[];
  cursor: { y: number; m: number };
  onMove: (delta: number) => void;
  selected: string;
  onSelect: (day: string) => void;
}) {
  const { t, date, tag } = useI18n();
  const counts = useMemo(() => countByDay(rows, bookingWhen), [rows]);
  const cells = monthGrid(cursor.y, cursor.m, 0);
  const heads = useMemo(() => {
    const f = new Intl.DateTimeFormat(tag, { weekday: "short", timeZone: "UTC" });
    return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2026, 0, 4 + i)))); // 4 January 2026 is a Sunday
  }, [tag]);
  const now = today();
  return (
    <section className="panel card" aria-label={t("commerce.viewMonth")}>
      <div className={s.monthHead}>
        <b>{date(new Date(Date.UTC(cursor.y, cursor.m, 1)), { month: "long", year: "numeric", timeZone: "UTC" })}</b>
        <button type="button" className="btn ghost sm" aria-label={t("commerce.prevMonth")} onClick={() => onMove(-1)}><span style={{ display: "inline-flex", transform: "rotate(180deg)" }}><Icon name="chev" size="s" /></span></button>
        <button type="button" className="btn ghost sm" aria-label={t("commerce.nextMonth")} onClick={() => onMove(1)}><Icon name="chev" size="s" /></button>
      </div>
      <div className={s.month}>
        {heads.map((h) => <span key={h} className={s.mh}>{h}</span>)}
        {cells.map((c, i) => {
          if (!c.date) return <span key={`b${i}`} className={`${s.md} ${s.blank}`} aria-hidden="true" />;
          const n = counts[c.date] ?? 0;
          const cls = `${s.md}${c.date === now ? ` ${s.now}` : ""}${selected === c.date ? ` ${s.sel}` : ""}`;
          const inner = (
            <>
              <span>{c.day}</span>
              {n > 0 && <div aria-hidden="true">{Array.from({ length: Math.min(n, 5) }, (_, k) => <i key={k} />)}</div>}
            </>
          );
          return n > 0 ? (
            <button key={c.date} type="button" className={cls} aria-pressed={selected === c.date} aria-label={t("commerce.dayPick", { date: date(new Date(`${c.date}T12:00:00`), { day: "numeric", month: "long" }), n })} onClick={() => onSelect(selected === c.date ? "" : c.date)}>{inner}</button>
          ) : (
            <span key={c.date} className={cls}>{inner}</span>
          );
        })}
      </div>
    </section>
  );
}

/** Month cursor helpers for the page: the first booking's month, or this month. */
export function startCursor(rows: BookingRow[]): { y: number; m: number } {
  const d = dayKey(rows.length ? bookingWhen(rows[0]) : "") || today();
  return { y: Number(d.slice(0, 4)), m: Number(d.slice(5, 7)) - 1 };
}

