"use client";

// The role tours: a short journey that moves between screens. It reuses the page-tour pieces (the veil, the box, the
// bubble, the focus trap and the placing maths) and the saved guide progress; the steps are data in lib/guide/roletour.ts.
//
// How a step runs: open its route (router.push), wait for one of its targets to be on screen, scroll to it and point at it.
// A target that never shows up (a locked feature, a menu folded away on a phone) makes the step skip itself, so the tour
// never blocks. Esc or the close button pauses (the position is kept on this device); "Skip the tour" ends it for good.
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { BrandDots } from "@/components/app/BrandDots";
import { useWs } from "@/components/app/WorkspaceContext";
import { useI18n } from "@/lib/i18n/client";
import { useGuideProgress, useSaveChanges } from "@/lib/guide/hooks";
import { isVisible, placeTip, scrollTarget, spotlight, type Box, type Size, type TipPosition } from "@/lib/guide/position";
import {
  ROLE_TOUR, ROLE_TOURS, ROLE_TOUR_EVENT, firstShown, isRoleTourId, localKey, needsNavigation, parseLocal, progressLabel,
  roleTourFor, serializeLocal, startIndex, startTour, stepAfter, stepsFor, tourCardVisible, tourStatus,
  type RoleStep, type RoleTourId,
} from "@/lib/guide/roletour";
import { planKind } from "@/lib/plan";
import type { EnterpriseFeature } from "@/lib/types";
import { useFocusTrap } from "./useFocusTrap";
import s from "./guide.module.css";

/** How long a target may take to appear (a page that is still loading its data) before the step is skipped. */
const WAIT_MS = 3500;
const POLL_MS = 150;

function boxOf(el: HTMLElement): Box | null {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { top: r.top, left: r.left, width: r.width, height: r.height } : null;
}
/** The first element of a selector that is really on screen (the phone bar and the sidebar both carry the same data-guide). */
function shown(selector: string): HTMLElement | null {
  try {
    return Array.from(document.querySelectorAll<HTMLElement>(selector)).find((el) => boxOf(el) !== null) ?? null;
  } catch {
    return null;
  }
}
const viewport = (): Size => ({ width: document.documentElement.clientWidth || window.innerWidth, height: window.innerHeight });
const reduced = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

interface RunnerProps {
  tour: RoleTourId;
  steps: RoleStep[];
  start: number;
  onStep: (stepId: string) => void;
  onFinish: () => void;
  onSkip: () => void;
  onPause: () => void;
}

function Runner({ tour, steps, start, onStep, onFinish, onSkip, onPause }: RunnerProps) {
  const { t, dir, number } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const ref = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(start);
  const [skipped, setSkipped] = useState<ReadonlySet<number>>(() => new Set());
  const skippedRef = useRef<ReadonlySet<number>>(skipped);
  const [selector, setSelector] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [target, setTarget] = useState<Box | null>(null);
  const [pos, setPos] = useState<TipPosition | null>(null);
  const way = useRef<1 | -1>(1);
  const pushed = useRef(-1);
  const step = steps[index];
  useFocusTrap(ref, onPause, "[data-primary]");

  const go = useCallback((to: number, dirn: 1 | -1) => {
    way.current = dirn;
    pushed.current = -1;
    setIndex(to);
  }, []);

  /** Move from a step; `missing` marks the step as skipped first (its target never came). */
  const move = useCallback(
    (from: number, dirn: 1 | -1, missing: boolean) => {
      let sk = skippedRef.current;
      if (missing) {
        sk = new Set(sk).add(from);
        skippedRef.current = sk;
        setSkipped(sk);
      }
      let to = stepAfter(from, dirn, steps.length, sk);
      // Nothing left behind us: carry on forward instead.
      if (to === null && dirn === -1 && missing) {
        dirn = 1;
        to = stepAfter(from, 1, steps.length, sk);
      }
      if (to === null) {
        if (dirn === 1) onFinish();
        return;
      }
      go(to, dirn);
    },
    [steps.length, go, onFinish],
  );
  const moveRef = useRef(move);
  moveRef.current = move;

  // Open the screen, wait for the target, scroll to it.
  useEffect(() => {
    setReady(false);
    setSelector(null);
    setTarget(null);
    let cancelled = false;
    const timers: number[] = [];
    const later = (fn: () => void, ms: number) => timers.push(window.setTimeout(() => !cancelled && fn(), ms));
    const missing = () => moveRef.current(index, way.current, true);

    if (needsNavigation(pathname, step)) {
      if (pushed.current !== index) {
        pushed.current = index;
        router.push(step.route as string);
      }
      // A screen that never opens (a redirect, a missing page) must not hold the tour.
      later(missing, WAIT_MS + 1500);
      return () => {
        cancelled = true;
        timers.forEach((x) => window.clearTimeout(x));
      };
    }
    if (!step.targets?.length) {
      setReady(true);
      return () => {
        cancelled = true;
      };
    }

    const started = Date.now();
    let opened = false;
    const look = () => {
      if (cancelled) return;
      if (step.openFirst && !opened) {
        const opener = shown(step.openFirst);
        if (opener) {
          opened = true;
          if (opener.getAttribute("aria-selected") !== "true") opener.click();
        }
      }
      const sel = firstShown(step.targets, (x) => shown(x) !== null);
      if (sel) {
        const el = shown(sel);
        const box = el ? boxOf(el) : null;
        let wait = 0;
        if (el && box) {
          const to = scrollTarget(box, viewport(), window.scrollY);
          if (to !== null) {
            window.scrollTo({ top: to, behavior: reduced() ? "auto" : "smooth" });
            wait = reduced() ? 0 : 350;
          }
        }
        setSelector(sel);
        later(() => setReady(true), wait);
        return;
      }
      if (Date.now() - started > WAIT_MS) missing();
      else later(look, POLL_MS);
    };
    look();
    return () => {
      cancelled = true;
      timers.forEach((x) => window.clearTimeout(x));
    };
    // The step object is stable for an index; the path decides when the screen is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, pathname]);

  // Remember where the person is.
  useEffect(() => {
    if (ready) onStep(step.id);
  }, [ready, step.id, onStep]);

  // Follow the target while the page scrolls or resizes.
  useEffect(() => {
    if (!selector || !ready) {
      setTarget(null);
      return;
    }
    let frame = 0;
    const measure = () => {
      const el = shown(selector);
      setTarget(el ? boxOf(el) : null);
    };
    const again = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("resize", again);
    window.addEventListener("scroll", again, true);
    const poll = window.setInterval(measure, 500);
    return () => {
      cancelAnimationFrame(frame);
      window.clearInterval(poll);
      window.removeEventListener("resize", again);
      window.removeEventListener("scroll", again, true);
    };
  }, [selector, ready]);

  // Place the bubble once its own size is known.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const vp = viewport();
    setPos(placeTip(target && isVisible(target, vp) ? target : null, { width: el.offsetWidth, height: el.offsetHeight }, vp, dir === "rtl"));
  }, [target, index, ready, dir]);

  const hasPrev = stepAfter(index, -1, steps.length, skipped) !== null;
  const hasNext = stepAfter(index, 1, steps.length, skipped) !== null;
  const { n, total } = progressLabel(index, steps.length, skipped);
  const spot = target ? spotlight(target, viewport()) : null;
  const def = ROLE_TOURS[tour];

  return (
    <div className={s.tourveil}>
      {spot ? <div className={s.spot} style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height }} aria-hidden="true" /> : <div className={`${s.spot} ${s.none}`} aria-hidden="true" />}
      <div
        ref={ref}
        className={s.bubble}
        role="dialog"
        aria-modal="true"
        aria-label={t("guide.rt.dialogLabel", { title: t(def.title) })}
        style={pos ? { top: pos.top, left: pos.left } : { top: 12, left: 12, visibility: "hidden" }}
      >
        <div aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {ready ? (
            <>
              <div className={s.meta}>
                <span>{t("guide.rt.stepOf", { n: number(n), total: number(total) })}</span>
                <button type="button" className={s.x} aria-label={t("guide.close")} onClick={onPause}><Icon name="x2" size="s" /></button>
              </div>
              <h3>{t(step.title)}</h3>
              <p>{t(step.text)}</p>
            </>
          ) : (
            <>
              <div className={s.meta}>
                <span>{t("guide.rt.opening")}</span>
                <button type="button" className={s.x} aria-label={t("guide.close")} onClick={onPause}><Icon name="x2" size="s" /></button>
              </div>
              <BrandDots size="s" hop />
            </>
          )}
        </div>
        <div className={s.acts}>
          <button type="button" className="btn ghost sm" onClick={onSkip}>{t("guide.rt.skip")}</button>
          {hasPrev && <button type="button" className="btn ghost sm" onClick={() => move(index, -1, false)}>{t("guide.rt.back")}</button>}
          <button type="button" className="btn sm" data-primary="" onClick={() => move(index, 1, false)}>{hasNext ? t("guide.rt.next") : t("guide.rt.finish")}</button>
        </div>
      </div>
    </div>
  );
}

// ---- the host: listens for startTour(), starts, saves

export interface HostProps {
  /** The tour this screen runs by default. */
  id: RoleTourId;
  /** What names the person on this device (a user id or an email). */
  userKey: string | number;
  /** Which Enterprise features the plan has; omitted means all (the staff area). */
  has?: (feature: EnterpriseFeature) => boolean;
  /** The plan's feature keys (store, team ...); omitted means all (the staff area). */
  features?: readonly string[];
  /** True while a screen blocks the app (a closed or suspended workspace): the tour does not start. */
  blocked?: boolean;
}

interface Run {
  id: RoleTourId;
  steps: RoleStep[];
  start: number;
}

export function RoleTourHost({ id, userKey, has, features, blocked }: HostProps) {
  const progressQ = useGuideProgress();
  const { save } = useSaveChanges();
  const [run, setRun] = useState<Run | null>(null);
  const progressRef = useRef(progressQ.data);
  progressRef.current = progressQ.data;
  const hasRef = useRef(has);
  hasRef.current = has;
  const featuresRef = useRef(features);
  featuresRef.current = features;
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  const key = localKey(userKey);

  useEffect(() => {
    const onStart = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const want: RoleTourId = isRoleTourId(detail) ? detail : id;
      // The staff area runs only its own tour, and the customer app never runs it.
      if ((want === "staff") !== (id === "staff")) return;
      if (blockedRef.current || runningRef.current) return;
      // Never over another dialog (the welcome, a form).
      if (document.querySelector('[aria-modal="true"]')) return;
      const list = progressRef.current;
      const status = tourStatus(list, want);
      let saved: string | null = null;
      try {
        const local = parseLocal(window.localStorage.getItem(key));
        if (local && local.id === want && status === "started") saved = local.step;
      } catch {
        /* storage blocked: begin at the start */
      }
      const steps = stepsFor(want, hasRef.current, featuresRef.current);
      if (steps.length === 0) return;
      if (status !== "started") save([{ guide_id: ROLE_TOUR, step_id: want, state: "shown" }]);
      setRun({ id: want, steps, start: startIndex(steps, saved) });
    };
    window.addEventListener(ROLE_TOUR_EVENT, onStart);
    return () => window.removeEventListener(ROLE_TOUR_EVENT, onStart);
  }, [id, key, save]);
  const runningRef = useRef(false);
  runningRef.current = run !== null;

  const forget = useCallback(() => {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* nothing to forget */
    }
  }, [key]);
  const remember = useCallback(
    (stepId: string) => {
      if (!run) return;
      try {
        window.localStorage.setItem(key, serializeLocal({ id: run.id, step: stepId }));
      } catch {
        /* storage blocked: the saved state still says "started" */
      }
    },
    [key, run],
  );
  const end = useCallback(
    (state: "done" | "dismissed") => {
      if (run) save([{ guide_id: ROLE_TOUR, step_id: run.id, state }]);
      forget();
      setRun(null);
    },
    [run, save, forget],
  );

  if (!run) return null;
  return <Runner key={run.id} tour={run.id} steps={run.steps} start={run.start} onStep={remember} onFinish={() => end("done")} onSkip={() => end("dismissed")} onPause={() => setRun(null)} />;
}

// ---- entry points

/** The tour that fits the signed-in person (the same four kinds the Home page uses). */
export function useMyRoleTour(): RoleTourId {
  const { isManager, isCompany, has, user } = useWs();
  const accountType = user.account_type;
  return useMemo(() => roleTourFor(planKind({ isManager, isCompany, has }), accountType), [isManager, isCompany, has, accountType]);
}

/** The "Take the tour" card on Home: shown until the tour is finished or put away. */
export function RoleTourCard() {
  const { t } = useI18n();
  const id = useMyRoleTour();
  const q = useGuideProgress();
  const { save } = useSaveChanges();
  const { has, current } = useWs();
  if (!q.data) return null;
  // Nothing left to show once the plan's missing screens are taken out: no card.
  if (stepsFor(id, has, current.subscription.feature_keys).length <= 1) return null;
  const status = tourStatus(q.data, id);
  if (!tourCardVisible(status)) return null;
  return (
    <section className={`panel card ${s.tourcard}`} aria-labelledby="rt-card-title" data-guide="role-tour-card">
      <span className={s.tourcardic} aria-hidden="true"><Icon name="eye" /></span>
      <div className={s.tourcardtx}>
        <h2 id="rt-card-title">{t("guide.rt.card.title")}</h2>
        <p>{t("guide.rt.card.text")}</p>
      </div>
      <div className={s.tourcardact}>
        <button type="button" className="btn sm" onClick={() => startTour(id)}>{status === "started" ? t("guide.rt.card.resume") : t("guide.rt.card.start")}</button>
        <button type="button" className="btn ghost sm" onClick={() => save([{ guide_id: ROLE_TOUR, step_id: id, state: "dismissed" }])}>{t("guide.rt.card.hide")}</button>
      </div>
    </section>
  );
}

/** A small panel for Settings: walk through the main screens again. */
export function RoleTourRestart() {
  const { t } = useI18n();
  const id = useMyRoleTour();
  return (
    <div className="pane" style={{ gap: 6 }}>
      <span className="sechead">{t("guide.rt.settings.title")}</span>
      <div className="hint">{t("guide.rt.settings.text")}</div>
      <div><button type="button" className="btn ghost sm" onClick={() => startTour(id)}>{t("guide.rt.settings.button")}</button></div>
    </div>
  );
}

/** A top-bar button for places without the Help menu (the staff area). */
export function TourMenuButton({ id }: { id: RoleTourId }) {
  const { t } = useI18n();
  return (
    <button type="button" className="btn ghost sm" onClick={() => startTour(id)} aria-label={t("guide.rt.menu")} title={t("guide.rt.menu")}>
      <Icon name="eye" size="s" /><span className={s.helptxt}>{t("guide.rt.menu")}</span>
    </button>
  );
}
