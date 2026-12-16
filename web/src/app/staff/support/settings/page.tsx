"use client";

// Support settings: business hours and holidays, chat on or off, automatic replies in English and Arabic, deadlines per priority,
// saved replies, blocked words, blocked visitors, and the state of the support mailbox. Only admins can change them.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorBox, useToast } from "@/components/app/ui";
import { DotsLoader } from "@/components/app/BrandDots";
import { Page } from "@/components/staff-admin/ui";
import { SupportTabs } from "@/components/staff-support/parts";
import k from "@/components/staff-support/console.module.css";
import { staffApi } from "@/lib/designs/api";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { staffSupportApi } from "@/lib/support/api";
import { ST } from "@/lib/support/staff-text";
import { PRIORITIES, type Canned, type DayHours, type SupportSettings } from "@/lib/support/types";

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const PRIO_COLOUR: Record<string, string> = { low: "var(--dot-green)", normal: "var(--dot-blue)", high: "var(--dot-orange)", urgent: "var(--danger, #C62828)" };

export default function SupportSettingsPage() {
  const { t, dateTime } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["staff-me"], queryFn: staffApi.me });
  const isAdmin = me.data?.staff_role === "admin";
  const q = useQuery({ queryKey: ["staff-support-settings"], queryFn: staffSupportApi.settings });
  const canned = useQuery({ queryKey: ["staff-canned"], queryFn: staffSupportApi.canned });
  const bans = useQuery({ queryKey: ["staff-bans"], queryFn: staffSupportApi.bans });
  const [f, setF] = useState<SupportSettings | null>(null);
  const [holidays, setHolidays] = useState("");
  const [blocked, setBlocked] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Partial<Canned> & { title: string; body_en: string }>({ title: "", body_en: "", body_ar: "" });

  useEffect(() => {
    if (q.data) {
      setF(q.data);
      setHolidays(q.data.holidays.join("\n"));
      setBlocked(q.data.blocked_words.join("\n"));
    }
  }, [q.data]);

  if (q.error && !q.data) return <div className="view"><ErrorBox error={q.error} onRetry={() => void q.refetch()} /></div>;
  if (q.isLoading || !f) return <div className="view"><DotsLoader label={t("staff.loading")} /></div>;
  const set = <K extends keyof SupportSettings>(key: K, v: SupportSettings[K]) => setF((x) => (x ? { ...x, [key]: v } : x));
  const lines = (text: string) => text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const setDay = (day: string, hours: DayHours) => set("business_hours", { ...f.business_hours, [day]: hours });

  async function save() {
    setBusy(true);
    setProblem("");
    try {
      const out = await staffSupportApi.saveSettings({
        timezone: f!.timezone, business_hours: Object.fromEntries(Object.entries(f!.business_hours).filter(([, v]) => v.length > 0)), holidays: lines(holidays), chat_enabled: f!.chat_enabled,
        chat_accept_seconds: f!.chat_accept_seconds, auto_reply_en: f!.auto_reply_en, auto_reply_ar: f!.auto_reply_ar, offline_reply_en: f!.offline_reply_en,
        offline_reply_ar: f!.offline_reply_ar, sla: f!.sla, blocked_words: lines(blocked), inbound_address: f!.inbound_address,
      });
      qc.setQueryData(["staff-support-settings"], out);
      toast(ST.saved);
    } catch (e) {
      setProblem(apiErrorText(e, t));
    } finally {
      setBusy(false);
    }
  }

  const dis = !isAdmin || busy;
  // "Changed" is worked out by comparing with the saved copy, so the save bar can say so.
  const saved = q.data;
  const dirty = !!saved && (JSON.stringify({ ...f, holidays: lines(holidays), blocked_words: lines(blocked) }) !== JSON.stringify({ ...saved, holidays: saved.holidays, blocked_words: saved.blocked_words }));
  const dot = (c: string) => <i aria-hidden="true" style={{ ["--c" as string]: c }} />;
  return (
    <Page title={ST.settingsTitle}>
      <SupportTabs />
      {!isAdmin && <div className="notice" role="note"><div className="grow">{ST.adminOnly}</div></div>}
      {problem && <div className="notice bad" role="alert"><div className="grow">{problem}</div></div>}

      <div className={k.cards}>
        <section className={`panel ${k.card}`} aria-labelledby="ss-hours">
          <h2 id="ss-hours">{dot("var(--dot-orange)")}{ST.hours}</h2>
          <p className={k.help}>{ST.hoursHelp}</p>
          <label className={k.field} style={{ maxInlineSize: 300 }}><b>{ST.tz}</b><input value={f.timezone} disabled={dis} onChange={(e) => set("timezone", e.target.value)} dir="ltr" /></label>
          <div className={k.days}>
            {DAYS.map((day) => {
              const windows = f.business_hours[day] ?? [];
              return (
                <div key={day} className={`${k.day} ${windows.length === 0 ? k.off : ""}`}>
                  <b>{ST.days[day]}</b>
                  <div className={k.wins}>
                    {windows.length === 0 && <span className="hint">{ST.closed}</span>}
                    {windows.map((w, i) => (
                      <span key={i} className={k.win}>
                        <input type="time" aria-label={`${ST.days[day]} start`} value={w[0]} disabled={dis} onChange={(e) => setDay(day, windows.map((x, n) => (n === i ? [e.target.value, x[1]] : x)) as DayHours)} />
                        <span aria-hidden="true">-</span>
                        <input type="time" aria-label={`${ST.days[day]} end`} value={w[1]} disabled={dis} onChange={(e) => setDay(day, windows.map((x, n) => (n === i ? [x[0], e.target.value] : x)) as DayHours)} />
                        <button type="button" className={k.x} disabled={dis} aria-label={`Remove ${ST.days[day]} hours`} onClick={() => setDay(day, windows.filter((_, n) => n !== i) as DayHours)}>x</button>
                      </span>
                    ))}
                    <button type="button" className="btn ghost sm" disabled={dis || windows.length >= 4} onClick={() => setDay(day, [...windows, ["09:00", "17:00"]] as DayHours)}>{ST.addWindow}</button>
                  </div>
                </div>
              );
            })}
          </div>
          <label className={k.field}><b>{ST.holidays}</b><textarea rows={4} value={holidays} disabled={dis} onChange={(e) => setHolidays(e.target.value)} dir="ltr" /></label>
        </section>

        <section className={`panel ${k.card}`} aria-labelledby="ss-chat">
          <h2 id="ss-chat">{dot("var(--dot-blue)")}{ST.chat}</h2>
          <label className={k.toggle}><input type="checkbox" checked={f.chat_enabled} disabled={dis} onChange={(e) => set("chat_enabled", e.target.checked)} /><span>{ST.chatOn}</span></label>
          <label className={k.field} style={{ maxInlineSize: 360 }}><b>{ST.acceptSeconds}</b><input type="number" min={30} max={600} value={f.chat_accept_seconds} disabled={dis} onChange={(e) => set("chat_accept_seconds", Number(e.target.value))} /></label>
        </section>

        <section className={`panel ${k.card}`} aria-labelledby="ss-auto">
          <h2 id="ss-auto">{dot("var(--dot-green)")}{ST.autoReplies}</h2>
          <div className={k.fields}>
            <label className={k.field}><b>{ST.autoEn}</b><textarea rows={3} value={f.auto_reply_en} disabled={dis} onChange={(e) => set("auto_reply_en", e.target.value)} /></label>
            <label className={k.field}><b>{ST.autoAr}</b><textarea rows={3} dir="rtl" value={f.auto_reply_ar} disabled={dis} onChange={(e) => set("auto_reply_ar", e.target.value)} /></label>
            <label className={k.field}><b>{ST.offlineEn}</b><textarea rows={3} value={f.offline_reply_en} disabled={dis} onChange={(e) => set("offline_reply_en", e.target.value)} /></label>
            <label className={k.field}><b>{ST.offlineAr}</b><textarea rows={3} dir="rtl" value={f.offline_reply_ar} disabled={dis} onChange={(e) => set("offline_reply_ar", e.target.value)} /></label>
          </div>
        </section>

        <section className={`panel ${k.card}`} aria-labelledby="ss-sla">
          <h2 id="ss-sla">{dot("var(--dot-orange)")}{ST.sla}</h2>
          <div className={k.sla}>
            <div className={`${k.slarow} ${k.head}`}><span>{ST.priority}</span><span>{ST.slaFirst}</span><span>{ST.slaResolve}</span></div>
            {PRIORITIES.map((p) => (
              <div key={p} className={k.slarow}>
                <span className={k.prio}>{dot(PRIO_COLOUR[p] ?? "var(--faint)")}{ST.priorities[p]}</span>
                <input type="number" min={1} aria-label={`${ST.priorities[p]} ${ST.slaFirst}`} value={f.sla[p]?.first ?? 0} disabled={dis} onChange={(e) => set("sla", { ...f.sla, [p]: { ...f.sla[p], first: Number(e.target.value) } })} />
                <input type="number" min={1} aria-label={`${ST.priorities[p]} ${ST.slaResolve}`} value={f.sla[p]?.resolve ?? 0} disabled={dis} onChange={(e) => set("sla", { ...f.sla, [p]: { ...f.sla[p], resolve: Number(e.target.value) } })} />
              </div>
            ))}
          </div>
        </section>

        <section className={`panel ${k.card}`} aria-labelledby="ss-block">
          <h2 id="ss-block">{dot("var(--dot-blue)")}{ST.blocked}</h2>
          <textarea rows={4} value={blocked} disabled={dis} onChange={(e) => setBlocked(e.target.value)} aria-label={ST.blocked} />
          <label className={k.field} style={{ maxInlineSize: 360 }}><b>{ST.inboundAddress}</b><input value={f.inbound_address} disabled={dis} onChange={(e) => set("inbound_address", e.target.value)} dir="ltr" /></label>
        </section>

        <section className={`panel ${k.card}`} aria-labelledby="ss-canned">
          <h2 id="ss-canned">{dot("var(--dot-green)")}{ST.cannedTitle}</h2>
          <p className={k.help}>{ST.cannedHelp}</p>
          <div className={k.canned}>
            {(canned.data ?? []).map((c) => (
              <div key={c.id} className={k.cannedrow}>
                <b dir="auto">{c.title}</b>
                <button type="button" className="btn ghost sm" disabled={!isAdmin} onClick={() => setDraft(c)}>{ST.open}</button>
                <button type="button" className="btn danger sm" disabled={!isAdmin} onClick={() => void staffSupportApi.deleteCanned(c.id).then(() => qc.invalidateQueries({ queryKey: ["staff-canned"] })).catch((e) => setProblem(apiErrorText(e, t)))}>{ST.cannedDelete}</button>
              </div>
            ))}
          </div>
          <div className={k.editor}>
            <label className={k.field}><b>{ST.cannedName}</b><input value={draft.title} disabled={!isAdmin} maxLength={80} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
            <div className={k.fields}>
              <label className={k.field}><b>{ST.cannedEn}</b><textarea rows={3} value={draft.body_en} disabled={!isAdmin} onChange={(e) => setDraft({ ...draft, body_en: e.target.value })} /></label>
              <label className={k.field}><b>{ST.cannedAr}</b><textarea rows={3} dir="rtl" value={draft.body_ar ?? ""} disabled={!isAdmin} onChange={(e) => setDraft({ ...draft, body_ar: e.target.value })} /></label>
            </div>
            <div><button type="button" className="btn sm" disabled={!isAdmin || !draft.title.trim() || !draft.body_en.trim()} onClick={() => void staffSupportApi.saveCanned(draft).then(() => { setDraft({ title: "", body_en: "", body_ar: "" }); toast(ST.saved); return qc.invalidateQueries({ queryKey: ["staff-canned"] }); }).catch((e) => setProblem(apiErrorText(e, t)))}>{draft.id ? ST.save : ST.cannedAdd}</button></div>
          </div>
        </section>

        <section className={`panel ${k.card}`} aria-labelledby="ss-bans">
          <h2 id="ss-bans">{dot("var(--danger, #C62828)")}{ST.bans}</h2>
          {(bans.data ?? []).length === 0 && <span className="hint">{ST.noBans}</span>}
          {(bans.data ?? []).map((b) => (
            <div key={b.id} className={k.ban}>
              <code>{b.ip_hash.slice(0, 8)}</code><span className="hint">{b.reason}</span><span className="hint">{ST.expires} {dateTime(b.expires_at)}</span><span className="grow" />
              <button type="button" className="btn ghost sm" disabled={!isAdmin} onClick={() => void staffSupportApi.unban(b.id).then(() => qc.invalidateQueries({ queryKey: ["staff-bans"] })).catch((e) => setProblem(apiErrorText(e, t)))}>{ST.unban}</button>
            </div>
          ))}
        </section>

        <section className={`panel ${k.card}`} aria-labelledby="ss-mail">
          <h2 id="ss-mail">{dot("var(--dot-blue)")}{ST.inboundTitle}</h2>
          <p className={k.help}>{ST.inboundHelp}</p>
          <dl className={k.kv}>
            <div><dt>{ST.replyTo}</dt><dd dir="ltr">{f.mail.reply_to || "-"}</dd></div>
            <div><dt>{ST.imap}</dt><dd>{f.mail.imap_configured ? `${ST.imapOn} (${f.mail.imap_folder})` : ST.imapOff}</dd></div>
            <div><dt>{ST.webhook}</dt><dd dir="ltr">{f.mail.webhook_path} - {f.mail.webhook_secret_set ? ST.webhookOn : ST.webhookOff}</dd></div>
            <div><dt>{ST.prefix}</dt><dd dir="ltr">{f.mail.ticket_prefix}</dd></div>
          </dl>
        </section>
      </div>

      <div className={k.savebar} role="group" aria-label={ST.save}>
        <span aria-live="polite">{dirty ? "You have changes that are not saved." : ""}</span>
        <button type="button" className="btn" disabled={dis} onClick={() => void save()}>{ST.save}</button>
      </div>
    </Page>
  );
}
