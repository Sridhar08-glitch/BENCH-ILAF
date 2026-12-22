"use client";

// The public page of an event: what, when and where, and the sign-up form. Same protection as the card's forms (a hidden honeypot
// field, the time the form was opened and the visitor's consent). The API decides: signed up, already signed up, or full.
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import s from "./event.module.css";
import { ConsentLine, Honeypot, emailOk } from "../../c/[code]/CommerceShell";
import { BrandDots } from "@/components/app/BrandDots";
import { QrPreview } from "@/components/app/ui";
import { Icon } from "@/components/Icon";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Logo } from "@/components/Logo";
import { countryName } from "@/lib/countries";
import { calendarUrl, isFullError, registerForEvent } from "@/lib/events/api";
import { dayDate, groupByDay } from "@/lib/events/agenda";
import { spotsOf } from "@/lib/events/helpers";
import { eventDateOptions } from "@/lib/events/time";
import type { PublicEvent, Session } from "@/lib/events/types";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { copyText } from "@/lib/tools/clipboard";

type Done = "signed" | "already" | "full" | null;

export function EventPublic({ event, sessions, card }: { event: PublicEvent; sessions: Session[]; card?: string }) {
  const { t, date, locale } = useI18n();
  const [form, setForm] = useState({ name: "", email: "", phone: "", company: "", note: "", website_url: "" });
  const [consent, setConsent] = useState(false);
  const [listed, setListed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done>(null);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const opened = useRef(Date.now());
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const spots = spotsOf(event);
  const host = event.host || t("network.evpHostFallback");
  const place = [event.location, event.city, countryName(event.country, locale)].filter(Boolean).join(", ");
  const closed = !event.upcoming;
  const full = spots.kind === "full" || done === "full";
  const days = groupByDay(sessions, event.timezone);
  const clock = (iso: string) => date(iso, eventDateOptions(event.timezone, true, false));

  async function copyCode() {
    setCopied(await copyText(code));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return setError(t("card.errName"));
    if (!emailOk(form.email)) return setError(t("card.errEmail"));
    if (!consent) return setError(t("card.errConsent"));
    setBusy(true);
    setError("");
    try {
      const r = await registerForEvent(event.id, {
        name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim() || undefined, company: form.company.trim() || undefined,
        note: form.note.trim() || undefined, consent: true, card, directory_opt_in: event.directory_enabled ? listed : undefined, website_url: form.website_url, opened_at: opened.current,
      });
      setCode(r.checkin_code);
      setDone(r.already ? "already" : "signed");
    } catch (err) {
      if (isFullError(err)) setDone("full");
      else setError(apiErrorText(err, t, "card.sendFailed"));
      setBusy(false);
    }
  }

  return (
    <div className={s.page}>
      <header className={s.top}>
        <Logo />
        <LanguageSwitcher />
      </header>
      <main className={s.main}>
        <article className={s.card}>
          <div className={s.head}>
            <p className={s.host}>{t("network.evpHost", { name: host })}</p>
            <h1 dir="auto"><BrandDots size="m" />{event.title}</h1>
          </div>
          <ul className={s.facts}>
            <li><Icon name="clock" size="s" /><span><b>{t("network.evpWhen")}</b>{date(event.starts_at, eventDateOptions(event.timezone))}{event.ends_at ? ` – ${date(event.ends_at, eventDateOptions(event.timezone))}` : ""}</span></li>
            {place && <li><Icon name="pin" size="s" /><span dir="auto"><b>{t("network.evpWhere")}</b>{place}</span></li>}
            {spots.kind === "left" && <li><Icon name="users" size="s" /><span><b>{t("network.evpSpots")}</b>{t("network.evSpots", { n: spots.n })}</span></li>}
          </ul>
          {event.description && <p className={s.about} dir="auto">{event.description}</p>}
          <div className={s.links}>
            <a className="btn ghost sm" href={calendarUrl(event.id)} download>{t("network.evlAddCalendar")}</a>
            <Link className="btn ghost sm" href={`/e/${encodeURIComponent(event.id)}/live`}>{t("network.evlLivePage")}</Link>
          </div>
          {days.length > 0 && (
            <section className={s.agenda} aria-labelledby="event-agenda">
              <h2 id="event-agenda">{t("network.evlPubAgenda")}</h2>
              {days.map((d) => (
                <div key={d.day} className={s.agendaDay}>
                  <h3>{date(dayDate(d.day), { dateStyle: "full" })}</h3>
                  <ul>
                    {d.items.map((row) => (
                      <li key={row.id}>
                        <span className={s.agendaTime} dir="ltr">{clock(row.starts_at)} – {clock(row.ends_at)}</span>
                        <span className={s.agendaBody}>
                          <b dir="auto">{row.title}</b>
                          {(row.speaker || row.room) && <small dir="auto">{[row.speaker, row.room].filter(Boolean).join(" · ")}</small>}
                          {row.description && <small dir="auto">{row.description}</small>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}

          {done === "signed" || done === "already" ? (
            <div className={s.done} role="status">
              <span className={s.tick} aria-hidden="true"><Icon name="check" size="l" /></span>
              <h2>{done === "signed" ? t("network.evpDone") : t("network.evpAlready")}</h2>
              <p>{done === "signed" ? t("network.evpDoneText", { title: event.title }) : t("network.evpAlreadyText")}</p>
              {code && (
                <div className={s.ticket}>
                  <h3>{t("network.evpTicketTitle")}</h3>
                  <span className={s.qr}><QrPreview text={code} label={t("network.evpTicketQr")} /></span>
                  <b className={`${s.code} ltr`} dir="ltr">{code}</b>
                  <button type="button" className="btn ghost sm" onClick={() => void copyCode()}>{copied ? t("network.evpTicketCopied") : t("network.evpTicketCopy")}</button>
                  <p>{t("network.evpTicketText")}</p>
                  {event.directory_enabled && <Link className="btn ghost sm" href={`/e/${encodeURIComponent(event.id)}/people`}>{t("network.evpPeopleLink")}</Link>}
                </div>
              )}
            </div>
          ) : closed ? (
            <p className={s.notice} role="status">{t("network.evpEnded")}</p>
          ) : full ? (
            <div className={s.notice} role="status"><b>{t("network.evpFull")}</b><span>{t("network.evpFullText")}</span></div>
          ) : (
            <form className={s.form} onSubmit={submit} noValidate>
              <h2>{t("network.evpFormTitle")}</h2>
              <label>
                <span>{t("card.formName")}<span aria-hidden="true"> *</span></span>
                <input dir="auto" value={form.name} onChange={set("name")} autoComplete="name" required />
              </label>
              <label>
                <span>{t("card.formEmail")}<span aria-hidden="true"> *</span></span>
                <input className="ltr" type="email" value={form.email} onChange={set("email")} autoComplete="email" required />
              </label>
              <div className={s.two}>
                <label>
                  <span>{t("card.formPhone")}</span>
                  <input className="ltr" type="tel" inputMode="tel" value={form.phone} onChange={set("phone")} autoComplete="tel" />
                </label>
                <label>
                  <span>{t("card.formCompany")}</span>
                  <input dir="auto" value={form.company} onChange={set("company")} autoComplete="organization" />
                </label>
              </div>
              <label>
                <span>{t("network.evpNote")}</span>
                <textarea dir="auto" rows={3} maxLength={500} value={form.note} onChange={set("note")} />
              </label>
              {event.directory_enabled && (
                <label className={s.listed}>
                  <input type="checkbox" checked={listed} onChange={(e) => setListed(e.target.checked)} />
                  <span><b>{t("network.evpDirectoryOpt")}</b><small>{t("network.evpDirectoryHint")}</small></span>
                </label>
              )}
              <Honeypot value={form.website_url} onChange={(v) => setForm((f) => ({ ...f, website_url: v }))} />
              <ConsentLine id="event-consent" text={t("network.evpConsent", { name: host })} checked={consent} onChange={setConsent} />
              {error && <p className={s.error} role="alert">{error}</p>}
              <button type="submit" className="btn" disabled={busy}>{busy ? t("network.evpSending") : t("network.evpSubmit")}</button>
            </form>
          )}
        </article>
      </main>
    </div>
  );
}
