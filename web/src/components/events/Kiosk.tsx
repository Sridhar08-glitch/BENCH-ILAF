"use client";

// Door kiosk for a tablet: a big code box that checks the person in and says "Welcome" for 4 seconds, and a form to register on the spot.
import { FloatField } from "@/components/ui/FloatField";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ConsentLine, emailOk } from "@/app/c/[code]/CommerceShell";
import { ErrorBox, SkeletonBlocks } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { eventsApi, registerForEvent } from "@/lib/events/api";
import { enqueue, isRetryable, knownFrom, offlineAnswer, readKnown, readQueue, SYNC_EVERY_MS, without, writeKnown, writeQueue, type Waiting } from "@/lib/events/offline";
import { cleanCode, kioskCodeReady, KIOSK_RESET_MS, type KioskState } from "@/lib/events/helpers";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import s from "./eventtools.module.css";

const BLANK = { name: "", email: "", phone: "", company: "" };

export function Kiosk({ id }: { id: string }) {
  const { t, number } = useI18n();
  const { current } = useWs();
  const qc = useQueryClient();
  const event = useQuery({ queryKey: ["events", current.id, id], queryFn: () => eventsApi.get(current.id, id) });
  const [state, setState] = useState<KioskState>({ kind: "idle" });
  const [mode, setMode] = useState<"code" | "register">("code");
  const [code, setCode] = useState("");
  const [form, setForm] = useState(BLANK);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState<number | null>(null);
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const queue = useRef<Waiting[]>([]);
  const syncing = useRef(false);
  const opened = useRef(Date.now());
  const timer = useRef<number | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);

  const reset = useCallback(() => {
    window.clearTimeout(timer.current);
    setState({ kind: "idle" });
    setMode("code");
    setCode("");
    setForm(BLANK);
    setConsent(false);
    window.setTimeout(() => input.current?.focus(), 50);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => { opened.current = Date.now(); }, [mode]);

  // The attendee list is cached on this device (code -> name), so "Welcome" can be shown when the network is down.
  const attendees = useQuery({ queryKey: ["events", current.id, id, "kiosk-known"], queryFn: () => eventsApi.registrations(current.id, id), refetchInterval: 60_000, retry: false });
  useEffect(() => { if (attendees.data) writeKnown(id, knownFrom(attendees.data.results)); }, [attendees.data, id]);

  const keep = useCallback((next: Waiting[]) => { queue.current = next; setWaiting(next); writeQueue(id, next); }, [id]);
  // Send the waiting check-ins one by one; stop at the first one the network refuses, keep the rest for the next try.
  const sync = useCallback(async () => {
    if (syncing.current || queue.current.length === 0) return;
    syncing.current = true;
    try {
      for (const w of [...queue.current]) {
        try {
          const a = await eventsApi.checkIn(current.id, id, w.code);
          setChecked(a.checked_in_count);
        } catch (err) {
          if (isRetryable(err)) break;
          // A code the server does not know can never succeed: drop it.
        }
        keep(without(queue.current, [w.code]));
      }
      void qc.invalidateQueries({ queryKey: ["events", current.id] });
    } finally {
      syncing.current = false;
    }
  }, [current.id, id, keep, qc]);
  useEffect(() => {
    keep(readQueue(id));
    void sync();
    const again = () => void sync();
    window.addEventListener("online", again);
    const tick = window.setInterval(again, SYNC_EVERY_MS);
    return () => { window.removeEventListener("online", again); window.clearInterval(tick); };
  }, [id, keep, sync]);

  // Show a result, then go back to the empty code box.
  const show = useCallback((next: KioskState) => {
    setState(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(reset, KIOSK_RESET_MS);
  }, [reset]);

  async function submitCode(e: FormEvent) {
    e.preventDefault();
    if (!kioskCodeReady(code) || busy) return;
    setBusy(true);
    try {
      const a = await eventsApi.checkIn(current.id, id, cleanCode(code));
      setChecked(a.checked_in_count);
      void qc.invalidateQueries({ queryKey: ["events", current.id] });
      show({ kind: "welcome", name: a.registration.name, again: !!a.already_checked_in });
    } catch (err) {
      if (isRetryable(err)) {
        // No network: keep the check-in, and welcome the person only when the code is known from the cached list.
        const clean = cleanCode(code);
        const answer = offlineAnswer(clean, readKnown(id));
        keep(enqueue(queue.current, clean, Date.now()));
        show(answer.kind === "welcome" ? { kind: "welcome", name: answer.name, again: false } : { kind: "saved" });
      } else {
        show({ kind: "error", text: apiErrorText(err, t, "network.evCheckInFailed") });
      }
    } finally {
      setBusy(false);
    }
  }

  async function submitRegister(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    // A mistake in the form keeps what was typed (no reset); only a finished check-in or a wrong code resets the screen.
    const invalid = (text: string) => setState({ kind: "error", text });
    if (!form.name.trim()) return invalid(t("card.errName"));
    if (!emailOk(form.email)) return invalid(t("card.errEmail"));
    if (!consent) return invalid(t("card.errConsent"));
    setState({ kind: "idle" });
    setBusy(true);
    try {
      const r = await registerForEvent(id, {
        name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim() || undefined, company: form.company.trim() || undefined,
        consent: true, website_url: "", opened_at: opened.current,
      });
      if (!r.checkin_code) return invalid(t("network.evkAlreadyReg"));
      const a = await eventsApi.checkIn(current.id, id, r.checkin_code);
      setChecked(a.checked_in_count);
      void qc.invalidateQueries({ queryKey: ["events", current.id] });
      show({ kind: "welcome", name: a.registration.name, again: false });
    } catch (err) {
      invalid(apiErrorText(err, t, "card.sendFailed"));
    } finally {
      setBusy(false);
    }
  }

  if (event.isLoading) return <div className="view"><SkeletonBlocks rows={3} /></div>;
  if (event.error || !event.data) return <div className="view"><ErrorBox error={event.error} onRetry={() => void event.refetch()} /></div>;
  const ev = event.data;
  const inCount = checked ?? ev.checked_in_count;
  const set = (k: keyof typeof BLANK) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className={s.full} role="main" aria-label={t("network.evkPage")}>
      <div className={s.topBar}>
        <Link className={s.big} data-ghost="true" href="/app/events" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>{t("network.evkExit")}</Link>
        {ev.public && state.kind === "idle" && (
          <button type="button" className={s.big} data-ghost="true" onClick={() => setMode(mode === "code" ? "register" : "code")}>
            {mode === "code" ? t("network.evkOnSpot") : t("network.evkBack")}
          </button>
        )}
      </div>

      {state.kind === "welcome" ? (
        <div className={s.welcome} role="status">
          <h1>{t("network.evkWelcome")}</h1>
          <h1 dir="auto">{state.name}</h1>
          {state.again && <p>{t("network.evkAgain")}</p>}
        </div>
      ) : (
        <>
          <h1 dir="auto">{ev.title}</h1>
          {mode === "code" ? (
            <form className={s.kioskForm} onSubmit={(e) => void submitCode(e)}>
              <label htmlFor="kiosk-code"><p>{t("network.evkEnter")}</p></label>
              <input id="kiosk-code" ref={input} className={`${s.kioskInput} ltr`} dir="ltr" autoFocus value={code} onChange={(e) => setCode(e.target.value)}
                autoComplete="off" autoCapitalize="characters" spellCheck={false} inputMode="text" />
              <button type="submit" className={s.big} disabled={busy || !kioskCodeReady(code)}>{t("network.evkGo")}</button>
            </form>
          ) : (
            <form className={s.kioskForm} onSubmit={(e) => void submitRegister(e)} noValidate>
              <div className={s.kioskFields}>
                <FloatField label={t("card.formName")}>
                  <input dir="auto" value={form.name} onChange={set("name")} autoComplete="off" />
                </FloatField>
                <FloatField label={t("card.formEmail")}>
                  <input className="ltr" type="email" value={form.email} onChange={set("email")} autoComplete="off" />
                </FloatField>
                <FloatField label={t("card.formPhone")}>
                  <input className="ltr" type="tel" inputMode="tel" value={form.phone} onChange={set("phone")} autoComplete="off" />
                </FloatField>
                <FloatField label={t("card.formCompany")}>
                  <input dir="auto" value={form.company} onChange={set("company")} autoComplete="off" />
                </FloatField>
                <ConsentLine id="kiosk-consent" text={t("network.evpConsent", { name: current.name })} checked={consent} onChange={setConsent} />
              </div>
              <button type="submit" className={s.big} disabled={busy}>{t("network.evkSubmit")}</button>
            </form>
          )}
          {state.kind === "error" && <p className={s.bad} role="alert">{state.text}</p>}
          {state.kind === "saved" && <p role="status">{t("network.evkSaved")}</p>}
          {waiting.length > 0 && <p className={`${s.counter} ${s.waiting}`} role="status">{t("network.evkWaiting", { n: number(waiting.length) })}</p>}
          <p className={s.counter} role="status">{t("network.evkCounter", { n: number(inCount), total: number(Math.max(ev.registration_count, inCount)) })}</p>
        </>
      )}
    </div>
  );
}
