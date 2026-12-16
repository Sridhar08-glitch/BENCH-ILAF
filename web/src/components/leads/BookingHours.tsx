"use client";

// The weekly-hours editor of the Bookings page: pick a card, set the days and hours visitors can book, the meeting
// length, break and how far ahead, and see the free times they will get. Saves with the card's booking-settings call
// and shows the server's field errors under the fields they belong to.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { Switch } from "@/components/app/Switch";
import { ErrorBox, SkeletonBlocks, useToast } from "@/components/app/ui";
import { WEEK, dayName, safeHttps } from "@/components/card/sections/helpers";
import { EmptyState } from "@/components/guide/EmptyState";
import { timeZones } from "@/components/editor/content/HoursForm";
import { commerceApi, commerceKeys } from "@/lib/api-commerce";
import {
  BUFFER_MAX, DAYS_AHEAD_MAX, DAYS_AHEAD_MIN, SLOT_CHOICES, copyDay, dayLabel, previewSlots, replaceWindow, setDayOpen, slotLabel,
  weeklyProblem, windowsOf, withWindow, withoutWindow, type BookingSettings,
} from "@/lib/commerce/booking";
import { apiErrorText, apiFieldText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import s from "./bookingHours.module.css";

/** The server takes at most this many windows a week, and the form at most this many on one day. */
const MAX_WINDOWS = 21;
const PER_DAY = 4;
const FIELDS = ["timezone", "slot_minutes", "buffer_minutes", "days_ahead", "weekly", "meet_link", "location_note"];

export interface HoursCard {
  id: string;
  name: string;
}

export function BookingHours({ cards }: { cards: HoursCard[] }) {
  const { t } = useI18n();
  const [cardId, setCardId] = useState(cards[0]?.id ?? "");
  const id = cards.some((c) => c.id === cardId) ? cardId : cards[0]?.id ?? "";
  if (!id) return <EmptyState title={t("commerce.hoursNoCards")}>{t("commerce.hoursNoCardsText")}</EmptyState>;
  return (
    <div>
      {cards.length > 1 && (
        <label style={{ maxWidth: 360, marginBlockEnd: 14 }}>
          {t("commerce.hoursCard")}
          <select value={id} onChange={(e) => setCardId(e.target.value)}>
            {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      )}
      <HoursEditor key={id} cardId={id} />
    </div>
  );
}

function HoursEditor({ cardId }: { cardId: string }) {
  const { t, locale, number } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: commerceKeys.bookingSettings(cardId), queryFn: () => commerceApi.bookingSettings(cardId) });
  const [draft, setDraft] = useState<BookingSettings | null>(null);
  const [copyFrom, setCopyFrom] = useState<number | null>(null);
  const [targets, setTargets] = useState<number[]>([]);
  const saved = q.data;
  const cur = draft ?? saved ?? null;
  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);

  const save = useMutation({
    mutationFn: (v: BookingSettings) => commerceApi.saveBookingSettings(cardId, { ...v, meet_link: v.meet_link.trim() }),
    onSuccess: (r) => {
      qc.setQueryData(commerceKeys.bookingSettings(cardId), r);
      setDraft(null);
      toast(t("commerce.hoursSaved"));
    },
  });
  const err = (field: string) => (save.error ? apiFieldText(save.error, field, t) : undefined);

  const zones = useMemo(() => {
    const list = timeZones();
    return cur?.timezone && !list.includes(cur.timezone) ? [cur.timezone, ...list] : list;
  }, [cur?.timezone]);
  const days = useMemo(() => (cur ? previewSlots(cur, new Date(), 7) : []), [cur]);

  if (q.isLoading) return <SkeletonBlocks rows={4} />;
  if (q.error || !cur) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;

  const change = (patch: Partial<BookingSettings>) => { save.reset(); setDraft({ ...cur, ...patch }); };
  const problem = weeklyProblem(cur.weekly);
  const linkBad = cur.meet_link.trim() !== "" && !safeHttps(cur.meet_link.trim());
  const problemText = problem
    ? t(problem.kind === "overlap" ? "commerce.windowOverlap" : problem.kind === "order" ? "commerce.windowOrder" : "commerce.windowTime", { day: dayName(problem.d, locale) })
    : "";
  const blocked = !!problem || linkBad;
  const total = days.reduce((n, d) => n + d.slots.length, 0);
  // An error that belongs to no field above (a plan or role problem) is shown once, above the save bar.
  const loose = save.error && !FIELDS.some((f) => err(f)) ? apiErrorText(save.error, t, "commerce.saveFailed") : "";

  return (
    <div className={s.wrap}>
      <div className={s.col}>
        <div className="panel card">
          <div className="head"><h2><span className="chip"><Icon name="clock" size="s" /></span>{t("commerce.hoursTitle")}</h2></div>
          <p className="hint" style={{ margin: 0 }}>{t("commerce.hoursSub")}</p>
          <div className="toggle first">
            <div><b>{t("commerce.bookingOn")}</b><div className="hint">{t("commerce.bookingOnHint")}</div></div>
            <Switch checked={cur.enabled} label={t("commerce.bookingOn")} onChange={(enabled) => change({ enabled })} />
          </div>
          <label>
            {t("content.timezone")}
            <select className="ltr" value={cur.timezone} aria-invalid={!!err("timezone")} onChange={(e) => change({ timezone: e.target.value })}>
              {zones.map((z) => <option key={z} value={z}>{z}</option>)}
            </select>
            {err("timezone") && <span className={s.err} role="alert">{err("timezone")}</span>}
          </label>
          <div className="two">
            <label>
              {t("commerce.slotLength")}
              <select value={cur.slot_minutes} aria-invalid={!!err("slot_minutes")} onChange={(e) => change({ slot_minutes: Number(e.target.value) })}>
                {SLOT_CHOICES.map((m) => <option key={m} value={m}>{t("commerce.minutes", { n: number(m) })}</option>)}
              </select>
              {err("slot_minutes") && <span className={s.err} role="alert">{err("slot_minutes")}</span>}
            </label>
            <label>
              {t("commerce.buffer")}
              <input className="ltr" type="number" min={0} max={BUFFER_MAX} step={5} value={cur.buffer_minutes} aria-invalid={!!err("buffer_minutes")}
                onChange={(e) => change({ buffer_minutes: Math.min(BUFFER_MAX, Math.max(0, Math.floor(Number(e.target.value) || 0))) })} />
              {err("buffer_minutes") ? <span className={s.err} role="alert">{err("buffer_minutes")}</span> : <span className="hint">{t("commerce.bufferHint")}</span>}
            </label>
          </div>
          <label>
            {t("commerce.daysAhead")}
            <input className="ltr" type="number" min={DAYS_AHEAD_MIN} max={DAYS_AHEAD_MAX} value={cur.days_ahead} aria-invalid={!!err("days_ahead")}
              onChange={(e) => change({ days_ahead: Math.min(DAYS_AHEAD_MAX, Math.max(DAYS_AHEAD_MIN, Math.floor(Number(e.target.value) || DAYS_AHEAD_MIN))) })} />
            {err("days_ahead") ? <span className={s.err} role="alert">{err("days_ahead")}</span> : <span className="hint">{t("commerce.daysAheadHint", { min: number(DAYS_AHEAD_MIN), max: number(DAYS_AHEAD_MAX) })}</span>}
          </label>
        </div>

        <div className="panel card">
          <div className="head"><h2><span className="chip"><Icon name="clock" size="s" /></span>{t("commerce.weekHours")}</h2></div>
          <div>
            {WEEK.map((d) => {
              const wins = windowsOf(cur.weekly, d);
              const name = dayName(d, locale);
              return (
                <div key={d} className={s.day}>
                  <div className={s.dayName}>
                    <Switch checked={wins.length > 0} label={t("commerce.hoursOpenDay", { day: name })} onChange={(on) => change({ weekly: setDayOpen(cur.weekly, d, on) })} />
                    {name}
                  </div>
                  <div className={s.wins}>
                    {wins.length === 0 && <span className={s.closed}>{t("content.closedDay")}</span>}
                    {wins.map((w, i) => (
                      <div key={`${w.from}-${w.to}-${i}`} className={s.win}>
                        <input type="time" className="ltr" value={w.from} aria-label={`${name}: ${t("content.open")}`} onChange={(e) => change({ weekly: replaceWindow(cur.weekly, d, i, { from: e.target.value }) })} />
                        <span className={s.dash} aria-hidden="true">-</span>
                        <input type="time" className="ltr" value={w.to} aria-label={`${name}: ${t("content.close")}`} onChange={(e) => change({ weekly: replaceWindow(cur.weekly, d, i, { to: e.target.value }) })} />
                        <button type="button" className={s.iconbtn} aria-label={t("commerce.removeWindow", { day: name })} onClick={() => change({ weekly: withoutWindow(cur.weekly, d, i) })}><Icon name="trash" size="s" /></button>
                      </div>
                    ))}
                  </div>
                  <div className={s.tools}>
                    <button type="button" className={s.iconbtn} disabled={wins.length >= PER_DAY || cur.weekly.length >= MAX_WINDOWS} aria-label={t("commerce.addWindow", { day: name })} onClick={() => change({ weekly: withWindow(cur.weekly, d) })}><Icon name="plus" size="s" /></button>
                    <button type="button" className={s.iconbtn} disabled={wins.length === 0} aria-expanded={copyFrom === d} aria-label={t("commerce.hoursCopyAria", { day: name })} onClick={() => { setCopyFrom(copyFrom === d ? null : d); setTargets([]); }}><Icon name="copy" size="s" /></button>
                  </div>
                  {copyFrom === d && (
                    <div className={s.copy} role="group" aria-label={t("commerce.hoursCopyTo", { day: name })}>
                      <span>{t("commerce.hoursCopyTo", { day: name })}</span>
                      {WEEK.filter((x) => x !== d).map((x) => (
                        <label key={x} className={s.chip}>
                          <input type="checkbox" checked={targets.includes(x)} onChange={(e) => setTargets((l) => (e.target.checked ? [...l, x] : l.filter((y) => y !== x)))} />
                          {dayName(x, locale, "short")}
                        </label>
                      ))}
                      <button type="button" className="btn sm" disabled={targets.length === 0} onClick={() => { change({ weekly: copyDay(cur.weekly, d, targets) }); setCopyFrom(null); setTargets([]); }}>{t("commerce.hoursCopyApply")}</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <span className="hint">{t("commerce.hoursMax", { n: number(MAX_WINDOWS) })}</span>
          {problem && <p className={s.err} role="alert" style={{ margin: 0 }}>{problemText}</p>}
          {err("weekly") && <p className={s.err} role="alert" style={{ margin: 0 }}>{err("weekly")}</p>}
        </div>

        <div className="panel card">
          <label>
            {t("commerce.locationNote")}
            <input value={cur.location_note} maxLength={120} aria-invalid={!!err("location_note")} onChange={(e) => change({ location_note: e.target.value })} />
            {err("location_note") ? <span className={s.err} role="alert">{err("location_note")}</span> : <span className="hint">{t("commerce.locationNoteHint")}</span>}
          </label>
          <label>
            {t("commerce.meetLinkLabel")}
            <input className="ltr" type="url" inputMode="url" value={cur.meet_link} placeholder="https://" aria-invalid={linkBad || !!err("meet_link")} onChange={(e) => change({ meet_link: e.target.value })} />
            {(linkBad || err("meet_link")) && <span className={s.err} role="alert">{err("meet_link") ?? t("commerce.meetLinkBad")}</span>}
          </label>
        </div>

        {loose && <div className="notice bad" role="alert"><Icon name="alert" /><div className="grow">{loose}</div></div>}
        <div className={s.bar}>
          <button type="button" className="btn" disabled={!dirty || blocked || save.isPending} onClick={() => save.mutate(cur)}>{save.isPending ? t("common.saving") : t("commerce.hoursSave")}</button>
          <button type="button" className="btn ghost" disabled={!dirty || save.isPending} onClick={() => { setDraft(null); save.reset(); }}>{t("commerce.hoursUndo")}</button>
          <span className={s.dirty} role="status">{dirty ? t("commerce.hoursUnsaved") : ""}</span>
        </div>
      </div>

      <div className={s.col}>
        <div className="panel card">
          <div className="head"><h2><span className="chip"><Icon name="eye" size="s" /></span>{t("commerce.hoursPreview")}</h2></div>
          <p className="hint" style={{ margin: 0 }}>{t("commerce.hoursPreviewHint", { zone: cur.timezone })}</p>
          {!cur.enabled && <div className="notice" role="note"><Icon name="alert" /><div className="grow">{t("commerce.hoursPreviewOff")}</div></div>}
          <div className={s.pDays} aria-live="polite">
            {days.map((d) => (
              <div key={d.date} className={s.pDay}>
                <b>{dayLabel(d.date, locale)}<small>{t("commerce.hoursSlots", { n: number(d.slots.length) })}</small></b>
                {d.slots.length === 0 ? <span className={s.none}>{t("content.closedDay")}</span> : (
                  <div className={s.slots}>{d.slots.map((x) => <span key={x} className={`${s.slot} ltr`}>{slotLabel(x, locale)}</span>)}</div>
                )}
              </div>
            ))}
          </div>
          {total === 0 && <p className="hint" style={{ margin: 0 }}>{t("commerce.hoursPreviewNone")}</p>}
        </div>
      </div>
    </div>
  );
}
