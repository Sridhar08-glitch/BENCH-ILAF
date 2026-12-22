"use client";

// The agenda of one event (owners): the sessions in time order, and a form to add, change or delete one. Times are typed and
// shown in the event's own time zone.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorBox, SkeletonBlocks, useToast } from "@/components/app/ui";
import { Dialog } from "@/components/network/shared";
import { Icon } from "@/components/Icon";
import { eventsApi } from "@/lib/events/api";
import { groupByDay, sessionFormOf, sessionInputOf, sessionProblem, type SessionForm, type SessionProblem } from "@/lib/events/agenda";
import { eventDateOptions } from "@/lib/events/time";
import type { OwnerEvent, Session } from "@/lib/events/types";
import { tk } from "@/lib/i18n";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import s from "./events.module.css";

const PROBLEM_KEY = {
  title: tk("network.evlErrTitle"),
  starts: tk("network.evlErrStart"),
  ends: tk("network.evlErrEnd"),
  outside: tk("network.evlErrOutside"),
  order: tk("network.evlErrOrder"),
} as const satisfies Record<SessionProblem, string>;

export function AgendaDialog({ event, ws, onClose }: { event: OwnerEvent; ws: string; onClose: () => void }) {
  const { t, date } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const key = ["events", ws, event.id, "sessions"];
  const q = useQuery({ queryKey: key, queryFn: () => eventsApi.sessions(ws, event.id) });
  const [editing, setEditing] = useState<Session | "new" | null>(null);
  const [form, setForm] = useState<SessionForm | null>(null);
  const [error, setError] = useState("");
  const rows = q.data?.results ?? [];
  const limit = q.data?.limit ?? 60;
  const set = (k: keyof SessionForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => (f ? { ...f, [k]: e.target.value } : f));

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["events", ws] });
  };
  function open(row: Session | "new") {
    setEditing(row);
    setForm(sessionFormOf(row === "new" ? null : row, event));
    setError("");
  }
  const save = useMutation({
    mutationFn: (body: ReturnType<typeof sessionInputOf>) => (editing && editing !== "new" ? eventsApi.updateSession(ws, event.id, editing.id, body) : eventsApi.addSession(ws, event.id, body)),
    onSuccess: () => {
      refresh();
      toast(t("network.evlSessionSaved"));
      setEditing(null);
      setForm(null);
    },
    onError: (e) => setError(apiErrorText(e, t)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => eventsApi.removeSession(ws, event.id, id),
    onSuccess: () => {
      refresh();
      toast(t("network.evlSessionDeleted"));
    },
    onError: (e) => toast(apiErrorText(e, t)),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    const problem = sessionProblem(form, event);
    if (problem) return setError(t(PROBLEM_KEY[problem]));
    setError("");
    save.mutate(sessionInputOf(form, event.timezone));
  }

  const days = groupByDay(rows, event.timezone);
  const time = (iso: string) => date(iso, eventDateOptions(event.timezone, true, false));

  return (
    <Dialog title={t("network.evlAgendaTitle", { title: event.title })} onClose={onClose}>
      <p className={s.count}>{t("network.evlZoneNote", { zone: event.timezone })}</p>
      {form ? (
        <form onSubmit={submit} noValidate style={{ display: "grid", gap: 12 }}>
          <h3>{editing === "new" ? t("network.evlAddSession") : t("network.evlEditSession")}</h3>
          <label className={s.field}>{t("network.evlSTitle")}
            <input data-autofocus dir="auto" maxLength={140} value={form.title} onChange={set("title")} />
          </label>
          <div className={s.two}>
            <label className={s.field}>{t("network.evlSStart")}
              <input type="datetime-local" value={form.starts} onChange={set("starts")} />
            </label>
            <label className={s.field}>{t("network.evlSEnd")}
              <input type="datetime-local" value={form.ends} onChange={set("ends")} />
            </label>
          </div>
          <div className={s.two}>
            <label className={s.field}>{t("network.evlSSpeaker")}
              <input dir="auto" maxLength={120} value={form.speaker} onChange={set("speaker")} />
            </label>
            <label className={s.field}>{t("network.evlSRoom")}
              <input dir="auto" maxLength={100} value={form.room} onChange={set("room")} />
            </label>
          </div>
          <label className={s.field}>{t("network.evlSDesc")}
            <textarea dir="auto" rows={3} maxLength={1000} value={form.description} onChange={set("description")} />
          </label>
          <label className={s.field}>{t("network.evlSOrder")}
            <input className="ltr" inputMode="numeric" value={form.order} onChange={set("order")} />
          </label>
          {error && <p className={s.error} role="alert">{error}</p>}
          <div className={s.foot}>
            <button type="button" className="btn ghost" onClick={() => { setEditing(null); setForm(null); setError(""); }}>{t("common.cancel")}</button>
            <button type="submit" className="btn" disabled={save.isPending}>{t("network.evlSSave")}</button>
          </div>
        </form>
      ) : (
        <>
          {q.isLoading ? <SkeletonBlocks rows={2} /> : q.error ? <ErrorBox error={q.error} onRetry={() => void q.refetch()} /> : rows.length === 0 ? (
            <p>{t("network.evlAgendaEmpty")}</p>
          ) : (
            days.map((d) => (
              <section key={d.day} className={s.agendaDay}>
                <h3>{date(`${d.day}T12:00:00Z`, { dateStyle: "full", timeZone: "UTC" })}</h3>
                <ul className={s.rows}>
                  {d.items.map((row) => (
                    <li key={row.id} className={s.row}>
                      <b dir="auto">{row.title}</b>
                      <span>{time(row.starts_at)} – {time(row.ends_at)}</span>
                      {(row.speaker || row.room) && <span dir="auto">{[row.speaker, row.room].filter(Boolean).join(" · ")}</span>}
                      <span className={s.rowAct}>
                        <button type="button" className="btn ghost sm" onClick={() => open(row)}>{t("common.edit")}</button>
                        <button type="button" className="btn ghost sm" disabled={remove.isPending} onClick={() => remove.mutate(row.id)}>{t("common.delete")}</button>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
          <div className={s.foot}>
            <button type="button" className="btn ghost" data-autofocus onClick={onClose}>{t("common.close")}</button>
            <button type="button" className="btn" disabled={rows.length >= limit} onClick={() => open("new")}><Icon name="plus" size="s" />{t("network.evlAddSession")}</button>
          </div>
        </>
      )}
    </Dialog>
  );
}
