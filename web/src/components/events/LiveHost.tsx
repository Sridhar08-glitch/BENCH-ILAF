"use client";

// The live page of an event (owners): create, open and close polls with live result bars, read the questions, mark them answered or
// hide them, and show one poll or the top questions full screen for the room. Refreshes every 5 seconds while the tab is visible.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Empty, ErrorBox, PageHead, SkeletonBlocks, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { Icon } from "@/components/Icon";
import { eventsApi } from "@/lib/events/api";
import { cleanOptions, leadingOption, pollPercents, pollReady, shownQuestions, topQuestions } from "@/lib/events/agenda";
import { eventUrl } from "@/lib/events/helpers";
import type { OwnerLive, OwnerPoll, OwnerQuestion, PollStatus, QuestionStatus } from "@/lib/events/types";
import { tk, type MessageKey } from "@/lib/i18n";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { copyText } from "@/lib/tools/clipboard";
import s from "./live.module.css";

const STATUS_LABEL: Record<PollStatus, MessageKey> = {
  draft: tk("network.evlStDraft"),
  open: tk("network.evlStOpen"),
  closed: tk("network.evlStClosed"),
};

type Project = { kind: "poll"; id: string } | { kind: "questions" } | null;

export function LiveHost({ id }: { id: string }) {
  const { t, number } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const { current } = useWs();
  const ws = current.id;
  const key = ["events", ws, id, "live"];
  const q = useQuery({ queryKey: key, queryFn: () => eventsApi.live(ws, id), refetchInterval: 5000, refetchIntervalInBackground: false });
  const [project, setProject] = useState<Project>(null);
  const [showAll, setShowAll] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: key });
  const fail = (e: unknown) => toast(apiErrorText(e, t));

  const poll = useMutation({
    mutationFn: (v: { id: string; status: PollStatus }) => eventsApi.updatePoll(ws, id, v.id, { status: v.status }),
    onSuccess: refresh,
    onError: fail,
  });
  const dropPoll = useMutation({ mutationFn: (pid: string) => eventsApi.removePoll(ws, id, pid), onSuccess: refresh, onError: fail });
  const mark = useMutation({
    mutationFn: (v: { id: string; status: QuestionStatus }) => eventsApi.setQuestion(ws, id, v.id, v.status),
    onSuccess: refresh,
    onError: fail,
  });
  const dropQuestion = useMutation({ mutationFn: (qid: string) => eventsApi.removeQuestion(ws, id, qid), onSuccess: refresh, onError: fail });

  const data = q.data;
  const address = typeof window === "undefined" ? "" : `${eventUrl(window.location.origin, id)}/live`;
  async function copy() {
    toast((await copyText(address)) ? t("network.evlCopied") : t("network.evCopyFailed"));
  }

  if (q.isLoading) return <div className={`view ${s.page}`}><SkeletonBlocks rows={3} /></div>;
  if (q.error || !data) return <div className={`view ${s.page}`}><ErrorBox error={q.error} onRetry={() => void q.refetch()} /></div>;

  const questions = showAll ? [...data.questions].sort((a, b) => b.upvotes - a.upvotes) : shownQuestions(data.questions);
  const hiddenCount = data.questions.filter((x) => x.status === "hidden").length;

  return (
    <div className={`view ${s.page}`}>
      <PageHead title={t("network.evlTitle", { title: data.event.title })} sub={t("network.evlSub")}>
        <Link className="btn ghost" href="/app/events">{t("network.evlBack")}</Link>
      </PageHead>

      <div className={s.note} data-tone={data.live ? "good" : undefined} role="status">
        <b>{data.live ? t("network.evlNow") : t("network.evlNotLive")}</b>
        <span>{t("network.evlWindow")}</span>
        <span>{t("network.evlRegistered", { n: data.registered })}</span>
        <button type="button" className="btn ghost sm" onClick={() => void copy()}><Icon name="copy" size="s" />{t("network.evlCopyLink")}</button>
        <a className="btn ghost sm" href={`/e/${encodeURIComponent(id)}/live`} target="_blank" rel="noopener noreferrer">{t("network.evlOpenPage")}</a>
      </div>

      <section className={s.block} aria-labelledby="live-polls">
        <h2 id="live-polls">{t("network.evlPolls")}</h2>
        <NewPoll ws={ws} id={id} full={data.polls.length >= data.limits.polls} onDone={refresh} />
        {data.polls.length === 0 ? <p className={s.mute}>{t("network.evlPollsEmpty")}</p> : (
          <ul className={s.list}>
            {data.polls.map((p) => (
              <li key={p.id} className={s.item}>
                <div className={s.itemHead}>
                  <h3 dir="auto">{p.question}</h3>
                  <span className={s.chip} data-tone={p.status === "open" ? "good" : undefined}>{t(STATUS_LABEL[p.status])}</span>
                </div>
                <Bars poll={p} />
                <p className={s.mute}>{t("network.evlVotes", { n: number(p.total) })}</p>
                <div className={s.acts}>
                  {p.status !== "open" && <button type="button" className="btn sm" disabled={poll.isPending} onClick={() => poll.mutate({ id: p.id, status: "open" })}>{p.status === "closed" ? t("network.evlReopen") : t("network.evlOpen")}</button>}
                  {p.status === "open" && <button type="button" className="btn sm" disabled={poll.isPending} onClick={() => poll.mutate({ id: p.id, status: "closed" })}>{t("network.evlClose")}</button>}
                  <button type="button" className="btn ghost sm" onClick={() => setProject({ kind: "poll", id: p.id })}><Icon name="eye" size="s" />{t("network.evlProject")}</button>
                  <button type="button" className="btn ghost sm" disabled={dropPoll.isPending} onClick={() => dropPoll.mutate(p.id)}>{t("common.delete")}</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={s.block} aria-labelledby="live-questions">
        <div className={s.itemHead}>
          <h2 id="live-questions">{t("network.evlQuestions")}</h2>
          <span className={s.acts}>
            {hiddenCount > 0 && (
              <button type="button" className="btn ghost sm" aria-pressed={showAll} onClick={() => setShowAll((v) => !v)}>
                {showAll ? t("network.evlHideHidden") : t("network.evlShowHidden", { n: hiddenCount })}
              </button>
            )}
            <button type="button" className="btn ghost sm" onClick={() => setProject({ kind: "questions" })}><Icon name="eye" size="s" />{t("network.evlProjectQuestions")}</button>
          </span>
        </div>
        {questions.length === 0 ? (
          <Empty title={t("network.evlQuestionsEmpty")}>{t("network.evlQuestionsEmptyText")}</Empty>
        ) : (
          <ul className={s.list}>
            {questions.map((x) => (
              <li key={x.id} className={s.item} data-status={x.status}>
                <p className={s.qtext} dir="auto">{x.text}</p>
                <p className={s.mute}>
                  {t("network.evlUpvotes", { n: x.upvotes })} · {t("network.evlAsker", { name: x.asker })}
                  {x.status === "answered" && <span className={s.chip} data-tone="good">{t("network.evlAnswered")}</span>}
                  {x.status === "hidden" && <span className={s.chip}>{t("network.evlHidden")}</span>}
                </p>
                <div className={s.acts}>
                  <button type="button" className="btn sm" disabled={mark.isPending} onClick={() => mark.mutate({ id: x.id, status: x.status === "answered" ? "visible" : "answered" })}>
                    {x.status === "answered" ? t("network.evlMarkOpen") : t("network.evlMarkAnswered")}
                  </button>
                  <button type="button" className="btn ghost sm" disabled={mark.isPending} onClick={() => mark.mutate({ id: x.id, status: x.status === "hidden" ? "visible" : "hidden" })}>
                    {x.status === "hidden" ? t("network.evlUnhide") : t("network.evlHide")}
                  </button>
                  <button type="button" className="btn ghost sm" disabled={dropQuestion.isPending} onClick={() => dropQuestion.mutate(x.id)}>{t("common.delete")}</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {project && <Projector data={data} project={project} address={address} onClose={() => setProject(null)} />}
    </div>
  );
}

function Bars({ poll, big = false }: { poll: OwnerPoll; big?: boolean }) {
  const { number } = useI18n();
  const pct = pollPercents(poll.counts);
  const lead = leadingOption(poll.counts);
  return (
    <ul className={s.bars} data-big={big || undefined}>
      {poll.options.map((label, i) => (
        <li key={i} data-lead={lead === i || undefined}>
          <span className={s.barLabel} dir="auto">{label}</span>
          <span className={s.barTrack} role="img" aria-label={`${pct[i]}%`}><span className={s.barFill} style={{ inlineSize: `${pct[i]}%` }} /></span>
          <span className={s.barNum}>{number(pct[i])}% · {number(poll.counts[i] ?? 0)}</span>
        </li>
      ))}
    </ul>
  );
}

function NewPoll({ ws, id, full, onDone }: { ws: string; id: string; full: boolean; onDone: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [error, setError] = useState("");
  const create = useMutation({
    mutationFn: (status: PollStatus) => eventsApi.addPoll(ws, id, { question: question.trim(), options: cleanOptions(options), status }),
    onSuccess: () => {
      onDone();
      setQuestion("");
      setOptions(["", ""]);
      setOpen(false);
      toast(t("network.evlPollSaved"));
    },
    onError: (e) => setError(apiErrorText(e, t)),
  });
  function go(status: PollStatus) {
    if (!pollReady(question, options)) return setError(t("network.evlPollNeeds"));
    setError("");
    create.mutate(status);
  }
  if (!open) return <div><button type="button" className="btn" disabled={full} onClick={() => setOpen(true)}><Icon name="plus" size="s" />{t("network.evlNewPoll")}</button>{full && <p className={s.mute}>{t("network.evlPollsFull")}</p>}</div>;
  return (
    <form className={s.form} noValidate onSubmit={(e) => { e.preventDefault(); go("open"); }}>
      <label className={s.field}>{t("network.evlPollQuestion")}
        <input data-autofocus dir="auto" maxLength={200} value={question} onChange={(e) => setQuestion(e.target.value)} />
      </label>
      {options.map((o, i) => (
        <div key={i} className={s.optRow}>
          <label className={s.field}>{t("network.evlPollAnswer", { n: i + 1 })}
            <input dir="auto" maxLength={80} value={o} onChange={(e) => setOptions((all) => all.map((x, j) => (j === i ? e.target.value : x)))} />
          </label>
          {options.length > 2 && <button type="button" className="btn ghost sm" aria-label={t("network.evlPollRemove", { n: i + 1 })} onClick={() => setOptions((all) => all.filter((_, j) => j !== i))}><Icon name="x" size="s" /></button>}
        </div>
      ))}
      {options.length < 8 && <button type="button" className="btn ghost sm" onClick={() => setOptions((all) => [...all, ""])}><Icon name="plus" size="s" />{t("network.evlPollAddAnswer")}</button>}
      {error && <p className={s.error} role="alert">{error}</p>}
      <div className={s.acts}>
        <button type="button" className="btn ghost" onClick={() => { setOpen(false); setError(""); }}>{t("common.cancel")}</button>
        <button type="button" className="btn ghost" disabled={create.isPending} onClick={() => go("draft")}>{t("network.evlPollDraft")}</button>
        <button type="submit" className="btn" disabled={create.isPending}>{t("network.evlPollOpenNow")}</button>
      </div>
    </form>
  );
}

/** Full screen for the room: one poll with big result bars, or the top open questions. Escape or the button closes it. */
function Projector({ data, project, address, onClose }: { data: OwnerLive; project: NonNullable<Project>; address: string; onClose: () => void }) {
  const { t, number } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    box.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  async function fullscreen() {
    try { await box.current?.requestFullscreen(); } catch { /* the overlay already fills the window */ }
  }
  const poll: OwnerPoll | undefined = project.kind === "poll" ? data.polls.find((p) => p.id === project.id) : undefined;
  const top: OwnerQuestion[] = project.kind === "questions" ? topQuestions(data.questions, 5) : [];
  return (
    <div className={s.projector} ref={box} role="dialog" aria-modal="true" aria-label={t("network.evlProjectLabel")} tabIndex={-1}>
      <div className={s.projectorBar}>
        <span className={s.join} dir="ltr">{address}</span>
        <button type="button" className="btn ghost sm" onClick={() => void fullscreen()}>{t("network.evlFullScreen")}</button>
        <button type="button" className="btn sm" onClick={onClose}>{t("common.close")}</button>
      </div>
      {project.kind === "poll" ? (
        poll ? (
          <div className={s.projectorBody}>
            <h2 dir="auto">{poll.question}</h2>
            <Bars poll={poll} big />
            <p className={s.projectorSub}>{t("network.evlVotes", { n: number(poll.total) })}</p>
          </div>
        ) : <div className={s.projectorBody}><h2>{t("network.evlPollGone")}</h2></div>
      ) : (
        <div className={s.projectorBody}>
          <h2>{t("network.evlTopTitle")}</h2>
          {top.length === 0 ? <p className={s.projectorSub}>{t("network.evlTopEmpty")}</p> : (
            <ol className={s.topList}>
              {top.map((x) => (
                <li key={x.id}><span dir="auto">{x.text}</span><b>{t("network.evlUpvotes", { n: number(x.upvotes) })}</b></li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
