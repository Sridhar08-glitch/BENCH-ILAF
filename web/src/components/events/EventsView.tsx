"use client";

// Events (owners and admins): the upcoming and past events of the workspace, the form to add or change one, its sign-ups
// with a CSV download, and the link to its public page.
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CountrySelect } from "@/components/app/CountrySelect";
import { Empty, ErrorBox, PageHead, SkeletonBlocks, useToast } from "@/components/app/ui";
import { EmptyState } from "@/components/guide/EmptyState";
import { NetworkTabs } from "@/components/network/NetworkTabs";
import { useWs } from "@/components/app/WorkspaceContext";
import { AgendaDialog } from "./AgendaDialog";
import { Dialog } from "@/components/network/shared";
import { Icon } from "@/components/Icon";
import { ApiError, isUpgradeError } from "@/lib/api";
import { eventsApi } from "@/lib/events/api";
import { checkedInCount, cleanCode, filterRegistrations, thankRecipients, EMPTY_FORM, eventUrl, formOf, formProblem, inputOf, sortEvents, spotsOf, upcomingCount, type EventForm, type EventsWhen } from "@/lib/events/helpers";
import { COMMON_ZONES, eventDateOptions } from "@/lib/events/time";
import type { OwnerEvent } from "@/lib/events/types";
import { tk, type MessageKey } from "@/lib/i18n";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { copyText } from "@/lib/tools/clipboard";
import s from "./events.module.css";

const TABS: { id: EventsWhen; label: MessageKey }[] = [
  { id: "upcoming", label: tk("network.evTabUpcoming") },
  { id: "past", label: tk("network.evTabPast") },
  { id: "all", label: tk("network.evTabAll") },
];

const PROBLEM_KEY = {
  title: tk("network.evErrTitle"),
  starts: tk("network.evErrStart"),
  ends: tk("network.evErrEnd"),
  country: tk("network.evErrCountry"),
  capacity: tk("network.evErrCapacity"),
} as const;

export function EventsView() {
  const { t } = useI18n();
  const { current } = useWs();
  const [tab, setTab] = useState<EventsWhen>("upcoming");
  const [editing, setEditing] = useState<OwnerEvent | "new" | null>(null);
  const [deleting, setDeleting] = useState<OwnerEvent | null>(null);
  const [signups, setSignups] = useState<OwnerEvent | null>(null);
  const [thanks, setThanks] = useState<OwnerEvent | null>(null);
  const [agenda, setAgenda] = useState<OwnerEvent | null>(null);
  const q = useQuery({ queryKey: ["events", current.id], queryFn: () => eventsApi.list(current.id, "all") });
  const all = q.data?.results ?? [];
  const limit = q.data?.limit ?? null;
  const used = upcomingCount(all);
  const atLimit = limit !== null && used >= limit;
  const shown = sortEvents(all, tab);

  return (
    <div className={`view ${s.page}`}>
      <PageHead title={t("network.evTitle")} sub={t("network.evSub")}>
        <button type="button" className="btn" onClick={() => setEditing("new")}><Icon name="plus" size="s" />{t("network.evNew")}</button>
      </PageHead>
      <NetworkTabs />

      {limit !== null && (
        <div className={s.note} data-tone={atLimit ? "warn" : undefined} role="status">
          <span>{t("network.evLimit", { used, limit })}</span>
          {atLimit && <><span>{t("network.evLimitReached")}</span><Link className="btn ghost sm" href="/app/billing">{t("network.evSeePlans")}</Link></>}
        </div>
      )}

      <div className="seg" role="group" aria-label={t("network.evTitle")} style={{ alignSelf: "flex-start" }}>
        {TABS.map((x) => <button key={x.id} type="button" aria-pressed={tab === x.id} onClick={() => setTab(x.id)}>{t(x.label)}</button>)}
      </div>

      {q.isLoading ? <SkeletonBlocks rows={3} /> : q.error ? <ErrorBox error={q.error} onRetry={() => void q.refetch()} /> : shown.length === 0 ? (
        <EmptyState title={t("network.evEmptyTitle")} helpSlug="events-create" action={<button type="button" className="btn sm" onClick={() => setEditing("new")}><Icon name="plus" size="s" />{t("network.evEmptyAction")}</button>}>{t("network.evEmptyText")}</EmptyState>
      ) : (
        <ul className={s.list}>
          {shown.map((e) => <EventItem key={e.id} e={e} onEdit={() => setEditing(e)} onDelete={() => setDeleting(e)} onSignups={() => setSignups(e)} onThanks={() => setThanks(e)} onAgenda={() => setAgenda(e)} />)}
        </ul>
      )}

      {editing && <EventDialog event={editing === "new" ? null : editing} ws={current.id} onClose={() => setEditing(null)} />}
      {deleting && <DeleteDialog event={deleting} ws={current.id} onClose={() => setDeleting(null)} />}
      {signups && <SignupsDialog event={signups} ws={current.id} onClose={() => setSignups(null)} />}
      {agenda && <AgendaDialog event={agenda} ws={current.id} onClose={() => setAgenda(null)} />}
      {thanks && <ThankDialog event={thanks} ws={current.id} onClose={() => setThanks(null)} />}
    </div>
  );
}

function EventItem({ e, onEdit, onDelete, onSignups, onThanks, onAgenda }: { e: OwnerEvent; onEdit: () => void; onDelete: () => void; onSignups: () => void; onThanks: () => void; onAgenda: () => void }) {
  const { t, date } = useI18n();
  const toast = useToast();
  const spots = spotsOf(e);
  const place = [e.location, e.city].filter(Boolean).join(", ");
  async function copy() {
    const ok = await copyText(eventUrl(window.location.origin, e.id));
    toast(ok ? t("network.evLinkCopied") : t("network.evCopyFailed"));
  }
  return (
    <li className={s.item}>
      <div className={s.itemHead}>
        <h2 dir="auto">{e.title}</h2>
        <span className={s.chips}>
          <span className={s.chip} data-tone={e.public ? "good" : undefined}>{e.public ? t("network.evPublic") : t("network.evPrivate")}</span>
          {!e.upcoming && <span className={s.chip}>{t("network.evTabPast")}</span>}
          {spots.kind === "full" && <span className={s.chip} data-tone="bad">{t("network.evFull")}</span>}
          {spots.kind === "left" && <span className={s.chip} data-tone="accent">{t("network.evSpots", { n: spots.n })}</span>}
        </span>
      </div>
      <div className={s.meta}>
        <span><Icon name="clock" size="s" />{date(e.starts_at, eventDateOptions(e.timezone))}{e.ends_at ? ` – ${date(e.ends_at, eventDateOptions(e.timezone))}` : ""}</span>
        {place && <span dir="auto"><Icon name="pin" size="s" />{place}</span>}
        <span><Icon name="users" size="s" />{t("network.evRegs", { n: e.registration_count })}</span>
        {e.registration_count > 0 && <span><Icon name="check" size="s" />{t("network.evCheckedCount", { n: e.checked_in_count, total: e.registration_count })}</span>}
      </div>
      {e.description && <p className={s.desc} dir="auto">{e.description}</p>}
      <div className={s.acts}>
        <button type="button" className="btn sm" onClick={onSignups}>{t("network.evSignups")}</button>
        {e.registration_count > 0 && <button type="button" className="btn ghost sm" onClick={onThanks}>{t("network.evThankBtn")}</button>}
        <button type="button" className="btn ghost sm" onClick={onAgenda}>{t("network.evlAgendaBtn", { n: e.session_count })}</button>
        <Link className="btn ghost sm" href={`/app/events/${e.id}/live`}>{t("network.evlLiveBtn")}</Link>
        <Link className="btn ghost sm" href={`/app/events/${e.id}/report`}>{t("network.evReportBtn")}</Link>
        <Link className="btn ghost sm" href={`/app/events/${e.id}/booth`}>{t("network.evBoothBtn")}</Link>
        <Link className="btn ghost sm" href={`/app/events/${e.id}/kiosk`}>{t("network.evKioskBtn")}</Link>
        {e.public && <button type="button" className="btn ghost sm" onClick={() => void copy()}><Icon name="copy" size="s" />{t("network.evCopyLink")}</button>}
        {e.public && <a className="btn ghost sm" href={`/e/${encodeURIComponent(e.id)}`} target="_blank" rel="noopener noreferrer">{t("network.evOpenPage")}</a>}
        <button type="button" className="btn ghost sm" onClick={onEdit}>{t("common.edit")}</button>
        <button type="button" className="btn ghost sm" onClick={onDelete}>{t("common.delete")}</button>
      </div>
    </li>
  );
}

function EventDialog({ event, ws, onClose }: { event: OwnerEvent | null; ws: string; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState<EventForm>(() => (event ? formOf(event) : { ...EMPTY_FORM }));
  const [error, setError] = useState<{ text: string; upgrade: boolean } | null>(null);
  const set = <K extends keyof EventForm>(k: K, v: EventForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const save = useMutation({
    mutationFn: () => (event ? eventsApi.update(ws, event.id, inputOf(form)) : eventsApi.create(ws, inputOf(form))),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["events", ws] });
      toast(event ? t("network.evSaved") : t("network.evCreated"));
      onClose();
    },
    onError: (e) => setError({ text: e instanceof ApiError && e.code === "plan_limit" ? t("network.evLimitReached") : apiErrorText(e, t), upgrade: isUpgradeError(e) }),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = formProblem(form);
    if (problem) return setError({ text: t(PROBLEM_KEY[problem]), upgrade: false });
    setError(null);
    save.mutate();
  }

  return (
    <Dialog title={event ? t("network.evEditTitle") : t("network.evNew")} onClose={onClose}>
      <form onSubmit={submit} noValidate style={{ display: "grid", gap: 12 }}>
        <label className={s.field}>{t("network.evFTitle")}
          <input data-autofocus dir="auto" maxLength={140} value={form.title} onChange={(e) => set("title", e.target.value)} />
        </label>
        <div className={s.two}>
          <label className={s.field}>{t("network.evFStart")}
            <input type="datetime-local" value={form.starts} onChange={(e) => set("starts", e.target.value)} />
          </label>
          <label className={s.field}>{t("network.evFEnd")}
            <input type="datetime-local" value={form.ends} onChange={(e) => set("ends", e.target.value)} />
          </label>
        </div>
        <label className={s.field}>{t("network.evFZone")}
          <select className="ltr" value={form.timezone} onChange={(e) => set("timezone", e.target.value)}>
            {(COMMON_ZONES.includes(form.timezone) ? COMMON_ZONES : [form.timezone, ...COMMON_ZONES]).map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
          </select>
        </label>
        <label className={s.field}>{t("network.evFLocation")}
          <input dir="auto" maxLength={160} value={form.location} onChange={(e) => set("location", e.target.value)} />
        </label>
        <div className={s.two}>
          <label className={s.field}>{t("network.evFCity")}
            <input dir="auto" maxLength={60} value={form.city} onChange={(e) => set("city", e.target.value)} />
          </label>
          <CountrySelect value={form.country.toUpperCase()} onChange={(c) => set("country", c)} />
        </div>
        <label className={s.field}>{t("network.evFDesc")}
          <textarea dir="auto" rows={4} maxLength={4000} value={form.description} onChange={(e) => set("description", e.target.value)} />
        </label>
        <label className={s.field}>{t("network.evFCapacity")}
          <input className="ltr" inputMode="numeric" value={form.capacity} onChange={(e) => set("capacity", e.target.value)} />
        </label>
        <label className={s.check}>
          <input type="checkbox" checked={form.public} onChange={(e) => set("public", e.target.checked)} />
          <span>{t("network.evFPublic")}</span>
        </label>
        <label className={s.check}>
          <input type="checkbox" checked={form.directory} onChange={(e) => set("directory", e.target.checked)} />
          <span>{t("network.evFDirectory")}</span>
        </label>
        <label className={s.check}>
          <input type="checkbox" checked={form.reminders} onChange={(e) => set("reminders", e.target.checked)} />
          <span>{t("network.evlReminders")}</span>
        </label>
        {error && (
          <p className={s.error} role="alert">
            {error.text} {error.upgrade && <Link href="/app/billing">{t("network.evSeePlans")}</Link>}
          </p>
        )}
        <div className={s.foot}>
          <button type="button" className="btn ghost" onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" className="btn" disabled={save.isPending}>{event ? t("common.save") : t("network.evCreate")}</button>
        </div>
      </form>
    </Dialog>
  );
}

function DeleteDialog({ event, ws, onClose }: { event: OwnerEvent; ws: string; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const del = useMutation({
    mutationFn: () => eventsApi.remove(ws, event.id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["events", ws] });
      toast(t("network.evDeleted"));
      onClose();
    },
    onError: (e) => toast(apiErrorText(e, t)),
  });
  return (
    <Dialog title={t("network.evDeleteTitle")} onClose={onClose}>
      <p dir="auto"><b>{event.title}</b></p>
      <p>{t("network.evDeleteText")}</p>
      <div className={s.foot}>
        <button type="button" className="btn ghost" data-autofocus onClick={onClose}>{t("common.cancel")}</button>
        <button type="button" className="btn" disabled={del.isPending} onClick={() => del.mutate()}>{t("common.delete")}</button>
      </div>
    </Dialog>
  );
}

function SignupsDialog({ event, ws, onClose }: { event: OwnerEvent; ws: string; onClose: () => void }) {
  const { t, dateTime } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const key = ["events", ws, event.id, "registrations"];
  const q = useQuery({ queryKey: key, queryFn: () => eventsApi.registrations(ws, event.id) });
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [door, setDoor] = useState("");
  const [doorMsg, setDoorMsg] = useState<{ text: string; bad: boolean } | null>(null);
  async function download() {
    setBusy(true);
    try { await eventsApi.downloadCsv(ws, event.id); } catch (e) { toast(apiErrorText(e, t)); } finally { setBusy(false); }
  }
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["events", ws] });
  };
  const checkIn = useMutation({
    mutationFn: (code: string) => eventsApi.checkIn(ws, event.id, code),
    onSuccess: (a) => {
      refresh();
      setDoor("");
      const name = a.registration.name;
      setDoorMsg({ text: a.already_checked_in ? t("network.evDoorAlready", { name }) : t("network.evDoorDone", { name }), bad: false });
    },
    onError: (e) => setDoorMsg({ text: apiErrorText(e, t, "network.evCheckInFailed"), bad: true }),
  });
  const undo = useMutation({
    mutationFn: (code: string) => eventsApi.undoCheckIn(ws, event.id, code),
    onSuccess: refresh,
    onError: (e) => toast(apiErrorText(e, t, "network.evCheckInFailed")),
  });
  function submitDoor(e: React.FormEvent) {
    e.preventDefault();
    const code = cleanCode(door);
    if (!code) return;
    setDoorMsg(null);
    checkIn.mutate(code);
  }
  const all = q.data?.results ?? [];
  const rows = filterRegistrations(all, search);
  return (
    <Dialog title={t("network.evSignupsOf", { title: event.title })} onClose={onClose}>
      {q.isLoading ? <SkeletonBlocks rows={2} /> : q.error ? <ErrorBox error={q.error} onRetry={() => void q.refetch()} /> : all.length === 0 ? (
        <p>{t("network.evNoSignups")}</p>
      ) : (
        <>
          <p className={s.count} role="status"><b>{t("network.evCheckedCount", { n: checkedInCount(all), total: all.length })}</b></p>
          <form className={s.door} onSubmit={submitDoor}>
            <label className={s.field}>{t("network.evDoorLabel")}
              <input className="ltr" dir="ltr" value={door} onChange={(e) => setDoor(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
            </label>
            <button type="submit" className="btn" disabled={checkIn.isPending || !cleanCode(door)}>{t("network.evDoorGo")}</button>
          </form>
          {doorMsg && <p className={doorMsg.bad ? s.error : s.okText} role={doorMsg.bad ? "alert" : "status"}>{doorMsg.text}</p>}
          <input type="search" dir="auto" aria-label={t("network.evSearch")} placeholder={t("network.evSearch")} value={search} onChange={(e) => setSearch(e.target.value)} />
          {rows.length === 0 ? <p>{t("network.evNoMatch")}</p> : (
            <ul className={s.rows}>
              {rows.map((r) => (
                <li key={r.id} className={s.row}>
                  <b dir="auto">{r.name}</b>
                  <span dir="auto">{[r.email, r.phone, r.company].filter(Boolean).join(" · ")}</span>
                  {r.note && <span dir="auto">&ldquo;{r.note}&rdquo;</span>}
                  <span>{dateTime(r.created_at)} · <span className="ltr" dir="ltr">{t("network.evCodeIs", { code: r.checkin_code })}</span></span>
                  <span className={s.rowAct}>
                    {r.checked_in_at ? (
                      <>
                        <span className={s.chip} data-tone="good">{t("network.evCheckedAt", { time: dateTime(r.checked_in_at) })}</span>
                        <button type="button" className="btn ghost sm" disabled={undo.isPending} onClick={() => undo.mutate(r.checkin_code)}>{t("network.evUndoCheckIn")}</button>
                      </>
                    ) : (
                      <button type="button" className="btn sm" disabled={checkIn.isPending} onClick={() => { setDoorMsg(null); checkIn.mutate(r.checkin_code); }}>{t("network.evCheckIn")}</button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <div className={s.foot}>
        <button type="button" className="btn ghost" data-autofocus onClick={onClose}>{t("common.close")}</button>
        <button type="button" className="btn" disabled={busy || all.length === 0} onClick={() => void download()}><Icon name="download" size="s" />{t("network.evDownload")}</button>
      </div>
    </Dialog>
  );
}

function ThankDialog({ event, ws, onClose }: { event: OwnerEvent; ws: string; onClose: () => void }) {
  const { t, dateTime } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["events", ws, event.id, "registrations"], queryFn: () => eventsApi.registrations(ws, event.id) });
  const [subject, setSubject] = useState(() => t("network.evThankDefaultSubject", { title: event.title }));
  const [message, setMessage] = useState(() => t("network.evThankDefaultMessage", { title: event.title }));
  const [only, setOnly] = useState(false);
  const [error, setError] = useState("");
  const rows = q.data?.results ?? [];
  const n = thankRecipients(rows, only);
  const send = useMutation({
    mutationFn: () => eventsApi.followUp(ws, event.id, { subject: subject.trim(), message: message.trim(), only_checked_in: only }),
    onSuccess: (a) => {
      void qc.invalidateQueries({ queryKey: ["events", ws] });
      toast(t("network.evThankSent", { n: a.queued }));
      onClose();
    },
    onError: (e) => setError(apiErrorText(e, t)),
  });
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!subject.trim()) return setError(t("network.evThankErrSubject"));
    if (!message.trim()) return setError(t("network.evThankErrMessage"));
    setError("");
    send.mutate();
  }
  return (
    <Dialog title={t("network.evThankTitle")} onClose={onClose}>
      <form onSubmit={submit} noValidate style={{ display: "grid", gap: 12 }}>
        <p>{t("network.evThankIntro")}</p>
        {event.follow_up_sent_at && <p className={s.note}>{t("network.evThankLast", { time: dateTime(event.follow_up_sent_at), n: event.follow_up_count })}</p>}
        <label className={s.field}>{t("network.evThankSubject")}
          <input data-autofocus dir="auto" maxLength={140} value={subject} onChange={(e) => setSubject(e.target.value)} />
        </label>
        <label className={s.field}>{t("network.evThankMessage")}
          <textarea dir="auto" rows={5} maxLength={4000} value={message} onChange={(e) => setMessage(e.target.value)} />
        </label>
        <label className={s.check}>
          <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />
          <span>{t("network.evThankOnlyIn")}</span>
        </label>
        <div className={s.preview} role="group" aria-label={t("network.evThankPreview")}>
          <small>{t("network.evThankPreview")}</small>
          <b dir="auto">{subject}</b>
          <p dir="auto">{message}</p>
          <small>{t("network.evThankFooter")}</small>
        </div>
        <p role="status">{q.isLoading ? "" : t("network.evThankWho", { n })}</p>
        {error && <p className={s.error} role="alert">{error}</p>}
        <div className={s.foot}>
          <button type="button" className="btn ghost" onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" className="btn" disabled={send.isPending || q.isLoading || n === 0}>{t("network.evThankSend")}</button>
        </div>
      </form>
    </Dialog>
  );
}
