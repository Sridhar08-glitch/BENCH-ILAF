"use client";

// The public "Try a demo card" page in three steps: pick a look, type your details (the card changes as you type), ask for a demo.
// No account and no upload. The card stays in the browser; only the request form at step 3 is sent, and only the look and colour
// travel with it. "Create this card for free" takes the look and the name to the sign-up page.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrandDots, DotsLoader } from "@/components/app/BrandDots";
import { CardView } from "@/components/card/CardView";
import { Scaled, Thumb } from "@/components/editor/design/Preview";
import { API_PUBLIC_URL } from "@/lib/config";
import { countryOptions } from "@/lib/countries";
import {
  ACCENT_CHOICES, DEMO_LOOKS, DEMO_TOPS, EMPTY_FORM, EMPTY_TYPED, FIELD_MAX, JOB_LABEL, carryOf, cleanAccent, demoCardData, formProblems, isBlank,
  registerHref, requestBody, sampleOf, saveCarry, type DemoForm, type DemoFormField, type DemoKit, type DemoTyped,
} from "@/lib/demo/demo";
import { useI18n } from "@/lib/i18n/client";
import { dirOf, type MessageKey, tk } from "@/lib/i18n";
import { belowOfTop } from "@/lib/library";
import { FONT_FACE, TEXT_SIZE_DEFAULT } from "@/lib/library/text";
import { COMPANY_SIZES } from "@/lib/staff-admin/sizes";
import s from "./Demo.module.css";

type Step = 1 | 2 | 3;
type Load = { state: "loading" } | { state: "failed" } | { state: "ready"; kits: Record<number, DemoKit> };

const FIELD_ERROR: Record<DemoFormField, MessageKey> = {
  name: tk("demo.errName"), email: tk("demo.errEmail"), company: tk("demo.errCompany"), size: tk("demo.errFields"), country: tk("demo.errCountry"), consent: tk("demo.errConsent"),
};

/** The sample content of the offered looks, from the public API (no sign-in). */
function useKits() {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    setLoad({ state: "loading" });
    fetch(`${API_PUBLIC_URL}/public/demo-kits?tops=${DEMO_TOPS.join(",")}`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("failed"))))
      .then((d: { kits: DemoKit[] }) => setLoad({ state: "ready", kits: Object.fromEntries(d.kits.map((k) => [k.top, k])) }))
      .catch((e) => { if (e?.name !== "AbortError") setLoad({ state: "failed" }); });
    return () => ctl.abort();
  }, [tries]);
  return { load, retry: () => setTries((n) => n + 1) };
}

export function DemoStudio() {
  const { t, locale } = useI18n();
  const { load, retry } = useKits();
  const [step, setStep] = useState<Step>(1);
  const [top, setTop] = useState<number | null>(null);
  const [typed, setTyped] = useState<DemoTyped>(EMPTY_TYPED);
  const [accent, setAccent] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const kits = load.state === "ready" ? load.kits : null;
  const kit = top && kits ? kits[top] ?? null : null;
  const dir = dirOf(locale);

  const pick = (n: number) => { setTop(n); setTyped(EMPTY_TYPED); setAccent(null); };
  const data = useMemo(() => (kit ? demoCardData(kit, typed, { accent, locale }) : null), [kit, typed, accent, locale]);
  const go = (n: Step) => { setStep(n); if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" }); };

  const steps: { n: Step; label: MessageKey }[] = [{ n: 1, label: tk("demo.stepLook") }, { n: 2, label: tk("demo.stepCard") }, { n: 3, label: tk("demo.stepRequest") }];

  return (
    <div className={s.wrap}>
      <div className={s.head}>
        <h1>{t("demo.title")}</h1>
        <p>{t("demo.lead")}</p>
      </div>
      <ol className={s.steps} aria-label={t("demo.stepsLabel")}>
        {steps.map((x) => (
          <li key={x.n} className={s.step} data-now={step === x.n} data-done={step > x.n} aria-current={step === x.n ? "step" : undefined}>
            <span className={s.stepNo}>{x.n}</span>{t(x.label)}
          </li>
        ))}
      </ol>
      <p className={s.hint} role="status">{t("demo.stepOf", { n: step, total: steps.length })}</p>
      <div className={s.grid}>
        <div>
          {step === 1 && <LookStep load={load} retry={retry} top={top} onPick={pick} onNext={() => go(2)} />}
          {step === 2 && kit && (
            <CardStep kit={kit} typed={typed} setTyped={setTyped} accent={accent} setAccent={setAccent} onBack={() => go(1)} onNext={() => go(3)} />
          )}
          {step === 3 && (
            <RequestStep typed={typed} top={top} accent={accent} sent={sent} onSent={() => setSent(true)} onBack={() => go(2)} />
          )}
        </div>
        <aside className={s.side} aria-label={t("demo.previewLabel")}>
          <div className={s.previewLabel}><BrandDots /> {t("demo.previewLabel")}</div>
          <div className={s.phone} role="img" aria-label={t("demo.previewAria")}>
            <div className={s.screen}>
              {data ? (
                <div {...({ inert: true } as object)}>
                  <Scaled width={300} ratio={2.1} dir={dirOf(data.locale ?? "en")}>
                    <CardView data={data} mode="preview" autoplay={false} />
                  </Scaled>
                </div>
              ) : (
                <div className={s.empty} style={{ direction: dir }}>{t("demo.lookHint")}</div>
              )}
            </div>
          </div>
          {top && (
            <div className={s.cta}>
              <Link
                href={registerHref(top)} className="btn"
                onClick={() => saveCarry(carryOf(top, typed, accent))}
                style={{ inlineSize: "100%", textAlign: "center", justifyContent: "center", ...(sent ? { background: "var(--d-green, #10B981)", borderColor: "var(--d-green, #10B981)" } : {}) }}
              >
                {t("demo.createFree")}
              </Link>
              <small>{t("demo.createHint")}</small>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- step 1
function LookStep({ load, retry, top, onPick, onNext }: { load: Load; retry: () => void; top: number | null; onPick: (n: number) => void; onNext: () => void }) {
  const { t, locale } = useI18n();
  const bases = useMemo(() => {
    if (load.state !== "ready") return {};
    return Object.fromEntries(Object.values(load.kits).map((k) => {
      const { design: _d, ...base } = demoCardData(k, EMPTY_TYPED, { locale });
      void _d;
      return [k.top, base];
    }));
  }, [load, locale]);
  return (
    <section className={s.panel} aria-labelledby="demo-look-h">
      <h2 id="demo-look-h"><BrandDots /> {t("demo.lookTitle")}</h2>
      <p className={s.hint}>{t("demo.lookHint")}</p>
      {load.state === "loading" && <div className={s.loading}><DotsLoader label={t("demo.lookLoading")} /></div>}
      {load.state === "failed" && (
        <div className={s.alert} role="alert">
          {t("demo.lookFailed")} <button type="button" className="btn ghost sm" onClick={retry}>{t("demo.retry")}</button>
        </div>
      )}
      {load.state === "ready" && (
        <ul className={s.looks}>
          {DEMO_LOOKS.filter((l) => load.kits[l.top]).map((l) => {
            const kit = load.kits[l.top];
            const on = top === l.top;
            return (
              <li key={l.top}>
                <button type="button" className={s.look} aria-pressed={on} aria-label={t("demo.lookAria", { job: t(JOB_LABEL[l.job]), name: kit.name })} onClick={() => onPick(l.top)}>
                  <span className={s.thumb}>
                    <Thumb
                      base={bases[l.top]} face={1} colour={0} top={l.top} below={belowOfTop(l.top)} photo brand_colors={false} foot={false}
                      font={FONT_FACE} size={TEXT_SIZE_DEFAULT} width={130} ratio={1.6}
                    />
                  </span>
                  <span className={s.lookJob}>{t(JOB_LABEL[l.job])}</span>
                  <span className={s.lookName}>{kit.name}</span>
                  {on && <span className={s.chosen}>{t("demo.lookChosen")}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className={s.row}>
        <span className={s.spacer} />
        <button type="button" className="btn" disabled={!top} onClick={onNext}>{t("demo.next")}</button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- step 2
function CardStep({ kit, typed, setTyped, accent, setAccent, onBack, onNext }: {
  kit: DemoKit; typed: DemoTyped; setTyped: (t: DemoTyped) => void; accent: string | null; setAccent: (a: string | null) => void; onBack: () => void; onNext: () => void;
}) {
  const { t } = useI18n();
  const sample = useMemo(() => sampleOf(kit), [kit]);
  const set = (k: keyof DemoTyped) => (e: React.ChangeEvent<HTMLInputElement>) => setTyped({ ...typed, [k]: e.target.value });
  const custom = accent && !(ACCENT_CHOICES as readonly string[]).includes(accent) ? accent : "#FF6B35";
  return (
    <section className={s.panel} aria-labelledby="demo-card-h">
      <h2 id="demo-card-h"><BrandDots /> {t("demo.cardTitle")}</h2>
      <p className={s.hint}>{t("demo.cardHint")}</p>
      <div className={s.fields}>
        <label className={s.field}>{t("demo.fName")}
          <input value={typed.name} onChange={set("name")} maxLength={FIELD_MAX.name} placeholder={sample.name} autoComplete="off" dir="auto" />
        </label>
        <label className={s.field}>{t("demo.fTitle")}
          <input value={typed.title} onChange={set("title")} maxLength={FIELD_MAX.title} placeholder={sample.title} autoComplete="off" dir="auto" />
        </label>
        <label className={s.field}>{t("demo.fCompany")}
          <input value={typed.company} onChange={set("company")} maxLength={FIELD_MAX.company} placeholder={sample.company} autoComplete="off" dir="auto" />
        </label>
        <label className={s.field}>{t("demo.fContact")}
          <input value={typed.contact} onChange={set("contact")} maxLength={FIELD_MAX.contact} placeholder={sample.contact} autoComplete="off" inputMode="email" dir="ltr" />
          <span className={s.fieldHint}>{t("demo.fContactHint")}</span>
        </label>
        <fieldset className={`${s.swatches} ${s.full}`}>
          <legend>{t("demo.colourTitle")}</legend>
          <button type="button" role="radio" aria-checked={accent === null} className={`${s.sw} ${s.swOwn}`} onClick={() => setAccent(null)}>{t("demo.colourOwn")}</button>
          {ACCENT_CHOICES.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={accent === c} aria-label={t("demo.colourPick", { hex: c })} className={s.sw} style={{ background: c }} onClick={() => setAccent(c)} />
          ))}
          <input type="color" className={s.swCustom} aria-label={t("demo.colourCustom")} value={custom} onChange={(e) => setAccent(cleanAccent(e.target.value))} />
        </fieldset>
      </div>
      <div className={s.row}>
        <button type="button" className="btn ghost sm" onClick={() => setTyped(sample)}>{t("demo.loadSample")}</button>
        {!isBlank(typed) && <button type="button" className="btn ghost sm" onClick={() => setTyped(EMPTY_TYPED)}>{t("demo.clearSample")}</button>}
      </div>
      <p className={s.note}>{t("demo.sampleNote")}</p>
      <div className={s.row}>
        <button type="button" className="btn ghost" onClick={onBack}>{t("demo.back")}</button>
        <span className={s.spacer} />
        <button type="button" className="btn" onClick={onNext}>{t("demo.next")}</button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- step 3
function RequestStep({ typed, top, accent, sent, onSent, onBack }: { typed: DemoTyped; top: number | null; accent: string | null; sent: boolean; onSent: () => void; onBack: () => void }) {
  const { t, locale } = useI18n();
  const countries = useMemo(() => countryOptions(locale), [locale]);
  const [form, setForm] = useState<DemoForm>(() => ({
    ...EMPTY_FORM, name: typed.name, company: typed.company, email: /@/.test(typed.contact) ? typed.contact : "",
  }));
  const opened = useRef(Date.now()); // when the page was opened: the API refuses a form sent faster than a person could fill it
  const [bad, setBad] = useState<DemoFormField[]>([]);
  const [busy, setBusy] = useState(false);
  const [general, setGeneral] = useState<MessageKey | null>(null);
  const set = useCallback(<K extends keyof DemoForm>(k: K, v: DemoForm[K]) => setForm((f) => ({ ...f, [k]: v })), []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const problems = formProblems(form);
    setBad(problems);
    setGeneral(null);
    if (problems.length) { setGeneral(tk("demo.errFields")); return; }
    const hp = (new FormData(e.currentTarget).get("website") as string | null) ?? "";
    setBusy(true);
    try {
      const res = await fetch("/demo/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...requestBody(form, { top, accent }, locale), website: hp, opened_at: opened.current }) });
      if (res.ok) onSent();
      else setGeneral(res.status === 429 ? tk("demo.errSlow") : res.status === 400 ? tk("demo.errFields") : tk("demo.errSend"));
    } catch {
      setGeneral(tk("demo.errSend"));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <section className={`${s.panel} ${s.sent}`} aria-live="polite">
        <h2><BrandDots size="m" hop /> {t("demo.sentTitle")}</h2>
        <p className={s.hint}>{t("demo.sentText")}</p>
        {top && <Link href={registerHref(top)} className="btn" onClick={() => saveCarry(carryOf(top, typed, accent))}>{t("demo.createFree")}</Link>}
      </section>
    );
  }
  const err = (f: DemoFormField) => (bad.includes(f) ? <span className={s.err} role="alert">{t(FIELD_ERROR[f])}</span> : null);
  return (
    <section className={s.panel} aria-labelledby="demo-req-h">
      <h2 id="demo-req-h"><BrandDots /> {t("demo.requestTitle")}</h2>
      <p className={s.hint}>{t("demo.requestLead")}</p>
      <form onSubmit={submit} noValidate>
        <div className={s.fields}>
          <label className={s.field} data-bad={bad.includes("name")}>{t("demo.fFullName")}
            <input value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={120} autoComplete="name" dir="auto" aria-invalid={bad.includes("name")} />
            {err("name")}
          </label>
          <label className={s.field} data-bad={bad.includes("email")}>{t("demo.fEmail")}
            <input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} maxLength={254} autoComplete="email" dir="ltr" aria-invalid={bad.includes("email")} />
            {err("email")}
          </label>
          <label className={s.field} data-bad={bad.includes("company")}>{t("demo.fOrg")}
            <input value={form.company} onChange={(e) => set("company", e.target.value)} maxLength={120} autoComplete="organization" dir="auto" aria-invalid={bad.includes("company")} />
            {err("company")}
          </label>
          <label className={s.field}>{t("demo.fSize")}
            <select value={form.size} onChange={(e) => set("size", e.target.value)}>
              <option value="">{t("demo.fSizeChoose")}</option>
              {COMPANY_SIZES.map((x) => <option key={x} value={x}>{t("demo.fSizePeople", { range: x })}</option>)}
            </select>
          </label>
          <label className={s.field} data-bad={bad.includes("country")}>{t("demo.fCountry")}
            <select value={form.country} onChange={(e) => set("country", e.target.value)} aria-invalid={bad.includes("country")} autoComplete="country">
              <option value="">{t("demo.fSizeChoose")}</option>
              {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
            {err("country")}
          </label>
          <label className={`${s.field} ${s.full}`}>{t("demo.fMessage")}
            <textarea rows={3} value={form.message} onChange={(e) => set("message", e.target.value)} maxLength={1000} dir="auto" />
          </label>
          <div className={`${s.full} ${s.hp}`} aria-hidden="true"><input type="text" name="website" tabIndex={-1} autoComplete="off" /></div>
          <div className={s.full}>
            <label className={s.consent}>
              <input type="checkbox" checked={form.consent} onChange={(e) => set("consent", e.target.checked)} aria-invalid={bad.includes("consent")} />
              <span>{t("demo.consent")} <Link href="/privacy">{t("demo.privacyLink")}</Link></span>
            </label>
            {err("consent")}
          </div>
        </div>
        {general && <div className={s.alert} role="alert" style={{ marginBlockStart: 14 }}>{t(general)}</div>}
        <div className={s.row}>
          <button type="button" className="btn ghost" onClick={onBack}>{t("demo.back")}</button>
          <span className={s.spacer} />
          <button type="submit" className="btn" disabled={busy}>{busy ? t("demo.sending") : t("demo.send")}</button>
        </div>
      </form>
    </section>
  );
}
