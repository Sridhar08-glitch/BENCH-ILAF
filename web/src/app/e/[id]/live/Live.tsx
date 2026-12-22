"use client";

// The attendee live page: enter the check-in code once (kept in this tab only), then vote in open polls, ask questions and upvote
// the ones you want answered. Refreshes every 5 seconds and pauses while the tab is hidden.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import s from "../event.module.css";
import l from "./live.module.css";
import { Honeypot } from "../../../c/[code]/CommerceShell";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Logo } from "@/components/Logo";
import { ApiError } from "@/lib/api";
import { liveApi } from "@/lib/events/api";
import { leadingOption, liveCodeKey, pollPercents, questionsLeft, shownQuestions } from "@/lib/events/agenda";
import { cleanCode } from "@/lib/events/helpers";
import type { LivePoll, LiveState } from "@/lib/events/types";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";

const REFRESH_MS = 5000;
const SLOW_MS = 20000;

function readCode(id: string): string {
  try { return window.sessionStorage.getItem(liveCodeKey(id)) ?? ""; } catch { return ""; }
}
function saveCode(id: string, code: string) {
  try {
    if (code) window.sessionStorage.setItem(liveCodeKey(id), code);
    else window.sessionStorage.removeItem(liveCodeKey(id));
  } catch { /* storage can be blocked; the code is just asked for again */ }
}

export function Live({ id }: { id: string }) {
  const { t } = useI18n();
  const [code, setCode] = useState("");
  const [typed, setTyped] = useState("");
  const [state, setState] = useState<LiveState | null>(null);
  const [notLive, setNotLive] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const alive = useRef(true);

  // "ok": loaded; "closed": the code is good but the event is not live now; "fail": wrong code or a network problem.
  const load = useCallback(async (c: string): Promise<"ok" | "closed" | "fail"> => {
    try {
      const next = await liveApi.state(id, c);
      if (!alive.current) return "ok";
      setState(next);
      setNotLive(false);
      setError("");
      return "ok";
    } catch (err) {
      if (!alive.current) return "fail";
      if (err instanceof ApiError && err.status === 404) {
        saveCode(id, "");
        setCode("");
        setState(null);
        setError(t("network.evlvBadCode"));
      } else if (err instanceof ApiError && err.code === "event_not_live") {
        setNotLive(true);
        return "closed";
      } else {
        setError(apiErrorText(err, t));
      }
      return "fail";
    }
  }, [id, t]);

  // The code kept in this tab, if any.
  useEffect(() => {
    alive.current = true;
    const saved = readCode(id);
    if (saved) {
      setCode(saved);
      void load(saved).finally(() => setReady(true));
    } else {
      setReady(true);
    }
    return () => { alive.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Refresh every few seconds while the tab can be seen.
  useEffect(() => {
    if (!code) return;
    let timer: number | undefined;
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      void load(code);
    };
    const start = () => {
      window.clearInterval(timer);
      timer = window.setInterval(tick, notLive ? SLOW_MS : REFRESH_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") { tick(); start(); } else window.clearInterval(timer);
    };
    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [code, load, notLive]);

  async function join(e: FormEvent) {
    e.preventDefault();
    const clean = cleanCode(typed);
    if (!clean) return setError(t("network.evlvBadCode"));
    setBusy(true);
    setError("");
    const result = await load(clean);
    setBusy(false);
    if (result !== "fail") {
      saveCode(id, clean);
      setCode(clean);
    }
  }

  function leave() {
    saveCode(id, "");
    setCode("");
    setState(null);
    setTyped("");
    setNotLive(false);
  }

  const title = state?.event.title;
  return (
    <div className={s.page}>
      <header className={s.top}>
        <Logo />
        <LanguageSwitcher />
      </header>
      <main className={s.main}>
        <article className={s.card}>
          <div className={s.head}>
            <h1 dir="auto">{title ? t("network.evlvTitle", { title }) : t("network.evlvTitleShort")}</h1>
          </div>
          {!ready ? null : !code ? (
            <form className={s.form} onSubmit={join} noValidate>
              <p>{t("network.evlvIntro")}</p>
              <label>
                <span>{t("network.evlvCode")}</span>
                <input className="ltr" dir="ltr" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
              </label>
              {error && <p className={s.error} role="alert">{error}</p>}
              <button type="submit" className="btn" disabled={busy}>{busy ? t("network.evlvChecking") : t("network.evlvJoin")}</button>
            </form>
          ) : notLive ? (
            <div className={s.notice} role="status"><b>{t("network.evlvNotLiveTitle")}</b><span>{t("network.evlvNotLive")}</span></div>
          ) : state ? (
            <LiveBody id={id} code={code} state={state} onChange={setState} />
          ) : (
            <p role="status">{error || t("network.evlvChecking")}</p>
          )}
          {code && error && state && <p className={s.error} role="alert">{error}</p>}
          <div className={l.foot}>
            {code && <button type="button" className="btn ghost sm" onClick={leave}>{t("network.evlvLeave")}</button>}
            <Link className="btn ghost sm" href={`/e/${encodeURIComponent(id)}`}>{t("network.evdBack")}</Link>
          </div>
        </article>
      </main>
    </div>
  );
}

function LiveBody({ id, code, state, onChange }: { id: string; code: string; state: LiveState; onChange: (s: LiveState) => void }) {
  const { t, number } = useI18n();
  const [text, setText] = useState("");
  const [trap, setTrap] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const opened = useRef(Date.now());
  const questions = shownQuestions(state.questions);
  const left = questionsLeft(state.questions, state.limits.questions_per_person);

  async function vote(poll: LivePoll, option: number) {
    setBusy(poll.id);
    setError("");
    try {
      const next = await liveApi.vote(id, code, poll.id, option);
      onChange({ ...state, polls: state.polls.map((p) => (p.id === poll.id ? next : p)) });
    } catch (err) {
      setError(apiErrorText(err, t, "network.evlvFailed"));
    } finally {
      setBusy("");
    }
  }

  async function ask(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy("ask");
    setError("");
    try {
      const made = await liveApi.ask(id, code, text.trim(), trap, opened.current);
      onChange({ ...state, questions: [...state.questions, made] });
      setText("");
      setSent(true);
      opened.current = Date.now();
    } catch (err) {
      setSent(false);
      setError(apiErrorText(err, t, "network.evlvFailed"));
    } finally {
      setBusy("");
    }
  }

  async function upvote(qid: string) {
    setBusy(qid);
    setError("");
    try {
      const next = await liveApi.upvote(id, code, qid);
      onChange({ ...state, questions: state.questions.map((q) => (q.id === qid ? next : q)) });
    } catch (err) {
      setError(apiErrorText(err, t, "network.evlvFailed"));
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <section className={l.block} aria-labelledby="lv-polls">
        <h2 id="lv-polls">{t("network.evlvPolls")}</h2>
        {state.polls.length === 0 ? <p className={l.mute}>{t("network.evlvNoPolls")}</p> : (
          <ul className={l.list}>
            {state.polls.map((p) => {
              const showResults = p.counts !== undefined;
              const pct = pollPercents(p.counts ?? []);
              const lead = leadingOption(p.counts ?? []);
              return (
                <li key={p.id} className={l.item}>
                  <h3 dir="auto">{p.question}</h3>
                  <span className={l.tag} data-tone={p.status === "open" ? "live" : undefined}>{p.status === "open" ? t("network.evlvLivePoll") : t("network.evlvFinal")}</span>
                  {showResults ? (
                    <ul className={l.bars}>
                      {p.options.map((label, i) => (
                        <li key={i} data-lead={lead === i || undefined}>
                          <span dir="auto">{label}{p.my_vote === i ? ` · ${t("network.evlvYourVote")}` : ""}</span>
                          <span className={l.num}>{number(pct[i])}%</span>
                          <span className={l.track} role="img" aria-label={`${pct[i]}%`}><span className={l.fill} style={{ inlineSize: `${pct[i]}%` }} /></span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className={l.choices}>
                      {p.options.map((label, i) => (
                        <button key={i} type="button" className="btn ghost" dir="auto" disabled={busy === p.id} onClick={() => void vote(p, i)}>{label}</button>
                      ))}
                    </div>
                  )}
                  {showResults && <p className={l.mute}>{t("network.evlvVotes", { n: number(p.total ?? 0) })}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className={l.block} aria-labelledby="lv-ask">
        <h2 id="lv-ask">{t("network.evlvAsk")}</h2>
        {left > 0 ? (
          <form className={s.form} onSubmit={ask} noValidate style={{ borderBlockStart: 0, paddingBlockStart: 0 }}>
            <label>
              <span>{t("network.evlvAskLabel")}</span>
              <textarea dir="auto" rows={3} maxLength={300} value={text} onChange={(e) => { setText(e.target.value); setSent(false); }} />
            </label>
            <Honeypot value={trap} onChange={setTrap} />
            <p className={l.mute}>{t("network.evlvAskLeft", { n: left })}</p>
            {sent && <p className={l.ok} role="status">{t("network.evlvAskSent")}</p>}
            <button type="submit" className="btn" disabled={busy === "ask" || !text.trim()}>{busy === "ask" ? t("network.evlvSending") : t("network.evlvAskSend")}</button>
          </form>
        ) : <p className={l.mute}>{t("network.evlvAskNone")}</p>}
        {error && <p className={s.error} role="alert">{error}</p>}
      </section>

      <section className={l.block} aria-labelledby="lv-questions">
        <h2 id="lv-questions">{t("network.evlvQuestions")}</h2>
        {questions.length === 0 ? <p className={l.mute}>{t("network.evlvNoQuestions")}</p> : (
          <ul className={l.list}>
            {questions.map((q) => (
              <li key={q.id} className={l.question} data-status={q.status}>
                <span className={l.qbody}>
                  <span dir="auto">{q.text}</span>
                  <small>
                    {q.mine && <b>{t("network.evlvYours")}</b>}
                    {q.status === "answered" && <b className={l.answered}>{t("network.evlvAnswered")}</b>}
                  </small>
                </span>
                <button
                  type="button" className="btn ghost sm" aria-pressed={q.voted}
                  aria-label={t("network.evlvUpvoteLabel", { n: q.upvotes })}
                  disabled={q.mine || q.voted || busy === q.id} onClick={() => void upvote(q.id)}
                >
                  <span aria-hidden="true">▲</span> {number(q.upvotes)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
