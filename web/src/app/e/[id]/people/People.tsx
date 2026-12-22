"use client";

// The attendee directory: enter the check-in code from your ticket, then see the name and company of the people who chose to be listed.
import Link from "next/link";
import { useState, type FormEvent } from "react";
import s from "../event.module.css";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Logo } from "@/components/Logo";
import { fetchDirectory } from "@/lib/events/api";
import { cleanCode, filterDirectory } from "@/lib/events/helpers";
import type { DirectoryAnswer } from "@/lib/events/types";
import { ApiError } from "@/lib/api";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";

export function People({ id }: { id: string }) {
  const { t, number } = useI18n();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<DirectoryAnswer | null>(null);
  const [search, setSearch] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const clean = cleanCode(code);
    if (!clean) return setError(t("network.evdBad"));
    setBusy(true);
    setError("");
    try {
      setData(await fetchDirectory(id, clean));
    } catch (err) {
      setError(err instanceof ApiError && err.status === 404 ? t("network.evdBad") : apiErrorText(err, t));
    } finally {
      setBusy(false);
    }
  }

  const rows = data ? filterDirectory(data.results, search) : [];

  return (
    <div className={s.page}>
      <header className={s.top}>
        <Logo />
        <LanguageSwitcher />
      </header>
      <main className={s.main}>
        <article className={s.card}>
          <div className={s.head}>
            <h1 dir="auto">{data ? t("network.evdEventTitle", { title: data.event.title }) : t("network.evdTitle")}</h1>
          </div>
          {!data ? (
            <form className={s.form} onSubmit={submit} noValidate>
              <p>{t("network.evdIntro")}</p>
              <label>
                <span>{t("network.evdCode")}</span>
                <input className="ltr" dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
              </label>
              {error && <p className={s.error} role="alert">{error}</p>}
              <button type="submit" className="btn" disabled={busy}>{busy ? t("network.evdChecking") : t("network.evdOpen")}</button>
            </form>
          ) : (
            <div className={s.form} style={{ borderBlockStart: 0, paddingBlockStart: 0 }}>
              <p role="status"><b>{t("network.evdCount", { n: number(data.count) })}</b></p>
              <p className={s.host}>{t("network.evdPrivacy")}</p>
              {data.count === 0 ? <p>{t("network.evdEmpty")}</p> : (
                <>
                  <input type="search" dir="auto" aria-label={t("network.evdSearch")} placeholder={t("network.evdSearch")} value={search} onChange={(e) => setSearch(e.target.value)} />
                  {rows.length === 0 ? <p>{t("network.evdNoMatch")}</p> : (
                    <ul className={s.facts}>
                      {rows.map((r, i) => (
                        <li key={`${r.name}-${i}`}><span dir="auto"><b>{r.company || " "}</b>{r.name}</span></li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}
          <Link className="btn ghost sm" href={`/e/${encodeURIComponent(id)}`}>{t("network.evdBack")}</Link>
        </article>
      </main>
    </div>
  );
}
