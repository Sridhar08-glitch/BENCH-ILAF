"use client";

// "Get your company live": the getting-started checklist (lib/guide) drawn as a three-colour progress ring with the steps
// grouped under Brand, People and Launch. The data, the saved marks, the hide and collapse choices and the all-done
// suggestions are the same as the old checklist card; only the presentation is new.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BrandDots } from "@/components/app/BrandDots";
import { useWs } from "@/components/app/WorkspaceContext";
import { Icon } from "@/components/Icon";
import { CHECKLIST, allDoneSuggestions, chosenAudience, stateOf } from "@/lib/guide/engine";
import { NEW_COMPANY_EVENT } from "@/lib/guide/api";
import { useGuideState, useSaveChanges } from "@/lib/guide/hooks";
import type { ProgressState } from "@/lib/guide/types";
import { useI18n } from "@/lib/i18n/client";
import { tk } from "@/lib/i18n";
import { ringArcs, setupSegments, type SetupGroupId } from "./setup";
import s from "./home.module.css";

const COLLAPSE_KEY = "bench.guide.collapsed";
const GROUP_LABEL = {
  brand: tk("dash.homeSetupBrand"),
  people: tk("dash.homeSetupPeople"),
  launch: tk("dash.homeSetupLaunch"),
} as const satisfies Record<SetupGroupId, string>;

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}

export function SetupCard() {
  const { t, number, dir } = useI18n();
  const { workspaces, current } = useWs();
  const { loading, audience, ctx, view, progress } = useGuideState();
  const { save: saveChanges, failed } = useSaveChanges();
  const save = (guide: string, step: string, state: ProgressState | "reset") => saveChanges([{ guide_id: guide, step_id: step, state }]);
  const [collapsed, setCollapsed] = useState(false);
  const [justHidden, setJustHidden] = useState(false);
  useEffect(() => setCollapsed(readCollapsed()), []);

  // A short burst of the three dots when the last step is finished while the person is looking.
  const [burst, setBurst] = useState(false);
  const was = useRef<boolean | null>(null);
  useEffect(() => {
    if (loading) return;
    if (was.current === false && view.complete) setBurst(true);
    was.current = view.complete;
  }, [loading, view.complete]);
  useEffect(() => {
    if (!burst) return;
    const id = window.setTimeout(() => setBurst(false), 1600);
    return () => window.clearTimeout(id);
  }, [burst]);

  if (loading) return null;
  const hidden = stateOf(progress, CHECKLIST, "hidden") === "dismissed";
  if (hidden) {
    return justHidden ? (
      <div className={`panel card ${s.hidden}`} role="status">
        <span>{t("guide.card.hidden")}</span>
        <button type="button" className={s.link} onClick={() => { save(CHECKLIST, "hidden", "reset"); setJustHidden(false); }}>{t("guide.card.undo")}</button>
      </div>
    ) : null;
  }

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  }

  const wantsCompany = chosenAudience(progress) === "company_owner" && current.kind === "personal" && !workspaces.some((w) => w.kind === "company");
  const sugs = view.complete ? allDoneSuggestions(ctx) : [];
  const segments = setupSegments(view);
  const radius = 60;
  const arcs = ringArcs(segments.map((g) => g.fraction), radius, 10, dir === "rtl");

  return (
    <section className={`panel card ${s.setup}`} aria-labelledby="home-setup-title" data-guide="getting-started">
      <div className={s.sHead}>
        <BrandDots size="s" />
        <h2 id="home-setup-title">{t(view.guide.title)}</h2>
        <span className="chip accent">{t("guide.card.progress", { done: number(view.finished), total: number(view.total) })}</span>
        <button type="button" className="btn ghost sm" aria-expanded={!collapsed} onClick={toggle} aria-label={collapsed ? t("guide.card.expand") : t("guide.card.collapse")}>
          <Icon name="chev" size="s" style={{ transform: collapsed ? undefined : "rotate(180deg)" }} />
        </button>
        <button type="button" className="btn ghost sm" onClick={() => { save(CHECKLIST, "hidden", "dismissed"); setJustHidden(true); }}>{t("guide.card.hide")}</button>
      </div>

      {!collapsed && (
        <>
          {wantsCompany && (
            <div className={s.sug}>
              <div className={s.body}><b>{t("guide.card.companyFirstTitle")}</b><small>{t("guide.card.companyFirstText")}</small></div>
              <button type="button" className="btn sm" onClick={() => window.dispatchEvent(new CustomEvent(NEW_COMPANY_EVENT))}>{t("guide.card.companyFirstAction")}</button>
            </div>
          )}
          {view.complete && (
            <div className={s.party} role="status">
              <b>{t("guide.card.allDoneTitle")}</b>
              <span>{t("guide.card.allDoneText")}</span>
            </div>
          )}
          {sugs.length > 0 && (
            <div className={s.sug} role="group" aria-label={t("guide.card.nextTitle")} style={{ flexDirection: "column", alignItems: "stretch" }}>
              {sugs.map((g) => (
                <div key={g.id} style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                  <div className={s.body}><b>{t(g.title)}</b><small>{t(g.text)}</small></div>
                  <Link className="btn sm" href={g.route}>{t(g.action)}</Link>
                </div>
              ))}
            </div>
          )}
          {failed && <span className="notice bad" role="alert" style={{ marginBlockStart: 10 }}>{t("guide.card.errorSaving")}</span>}

          <div className={s.sBody}>
            <div className={s.ring} role="img" aria-label={t("guide.card.ringLabel", { percent: number(view.percent) })}>
              <svg viewBox="0 0 150 150" aria-hidden="true">
                {segments.map((g, i) => (
                  <g key={g.id}>
                    <circle cx="75" cy="75" r={radius} fill="none" stroke="var(--surface-2)" strokeWidth="12" strokeLinecap="round" strokeDasharray={arcs[i].trackDash} transform={`rotate(${arcs[i].rotate} 75 75)`} />
                    <circle cx="75" cy="75" r={radius} fill="none" stroke={g.color} strokeWidth="12" strokeLinecap="round" strokeDasharray={arcs[i].fillDash} transform={`rotate(${arcs[i].rotate} 75 75)`} />
                  </g>
                ))}
              </svg>
              <div className={s.pct} aria-hidden="true"><div>{number(view.percent)}%<small>{t("dash.homeReady")}</small></div></div>
              {burst && <div className={s.celebrate} aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>}
            </div>

            <div className={s.groups}>
              {segments.map((g) => (
                <div key={g.id} style={{ display: "contents", ["--c" as string]: g.color }}>
                  <div className={s.gHead} style={{ color: g.color }}>
                    <i style={{ background: g.color }} />
                    {t(GROUP_LABEL[g.id])}
                    <small>{t("dash.homeGroupCount", { done: number(g.done), total: number(g.counted) })}</small>
                  </div>
                  <ol className={s.steps}>
                    {g.steps.map((sv) => {
                      const isNext = view.next?.step.id === sv.step.id;
                      const manual = stateOf(progress, audience, sv.step.id);
                      const status = sv.status === "done" ? t("guide.card.statusDone") : sv.status === "skipped" ? t("guide.card.statusSkipped") : t("guide.card.todo");
                      return (
                        <li key={sv.step.id} className={`${s.step} ${sv.status === "done" ? s.done : sv.status === "skipped" ? s.skipped : ""} ${isNext ? s.isnext : ""}`}>
                          <span className={s.tick} aria-hidden="true">{sv.status !== "todo" && <Icon name="check" size="s" />}</span>
                          <div className={s.sText}>
                            <b>{t(sv.step.title)}{sv.step.optional && <span className={s.tag}>{t("guide.card.optional")}</span>}{sv.status !== "todo" && <span className={s.tag}>{status}</span>}</b>
                            <small>{t(sv.step.text)}</small>
                          </div>
                          <div className={s.sActs}>
                            {sv.status === "todo" && <Link className={isNext ? "btn sm" : "btn ghost sm"} href={sv.href}>{t(sv.step.action ?? "guide.open")}</Link>}
                            {sv.status === "todo" && <button type="button" className={s.link} onClick={() => save(audience, sv.step.id, "done")}>{t("guide.card.markDone")}</button>}
                            {sv.status === "todo" && <button type="button" className={s.link} onClick={() => save(audience, sv.step.id, "skipped")}>{t("guide.card.skip")}</button>}
                            {sv.status !== "todo" && manual && !sv.auto && <button type="button" className={s.link} onClick={() => save(audience, sv.step.id, "reset")}>{t("guide.card.undoStep")}</button>}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
