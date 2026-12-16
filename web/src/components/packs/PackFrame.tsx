"use client";

// A company design on a card: the design file runs in a sandboxed iframe (opaque origin: no cookies, no storage, no access to this
// page). This component gives it the card's data and carries out the few things the design may ask for. It only follows links the
// page itself put in the data, it counts the click like the normal card does, and it shows the fallback when the design does not
// answer in time or the file is missing: the card is never blank.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { opensInNewTab } from "@/lib/card/href";
import { MEETING_FORM_HREF } from "@/lib/card/meeting";
import { PACK_SANDBOX, isPackUrl, parseChildMessage, resolveAction, type BenchActions, type BenchCardData } from "@/lib/packs/bridge";
import { cleanColors } from "@/lib/packs/bridge";
import type { PackColors } from "@/lib/types";
import styles from "./packs.module.css";

export type PackFrameState = "loading" | "ready" | "failed";

export interface PackFrameProps {
  /** The design file: /company-packs/<slug>/<key>.html (anything else is refused). */
  url: string;
  /** What the design is given. */
  data: BenchCardData;
  /** The real actions behind the data (a design can only ask for these). Without it nothing can be opened. */
  actions?: BenchActions;
  title: string;
  /** The pack's colour and logo, drawn while the design loads. */
  colors?: Partial<PackColors>;
  logoUrl?: string | null;
  /** The company name, written when the logo cannot load. */
  name?: string;
  /** Drawn in place of the frame when the design cannot be shown. */
  fallback?: ReactNode;
  /** A thumbnail: the design is shown but cannot be used (no clicks, no actions). */
  preview?: boolean;
  /** How long the design may take to say it is ready, from the moment the file has loaded. */
  readyTimeoutMs?: number;
  onState?: (s: PackFrameState) => void;
  /** The design said how tall its whole page is (so the caller can show the full card). */
  onSize?: (height: number) => void;
  /** Escape was pressed inside the design (a dialog showing it can close). */
  onEscape?: () => void;
  /** Change this number to make the design start its opening again. */
  replayKey?: number;
  /** A link was followed: count it (the kind is the card button's kind, like "Mobile"). */
  onLinkClick?: (kind: string) => void;
  /** The visitor asked to save the contact. Without it the contact file is downloaded. */
  onSave?: () => void;
  /** A button opens the card's own meeting form. */
  onMeeting?: () => void;
  className?: string;
  style?: CSSProperties;
}

export const READY_TIMEOUT_MS = 4000;
/** An absolute limit from the start, for a frame that never even loads. */
const LOAD_LIMIT_MS = 15000;

export function PackFrame({ url, data, actions, title, colors, logoUrl, name, fallback, preview, readyTimeoutMs = READY_TIMEOUT_MS, onState, onSize, onEscape, replayKey, onLinkClick, onSave, onMeeting, className, style }: PackFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<PackFrameState>(isPackUrl(url) ? "loading" : "failed");
  const [loaded, setLoaded] = useState(false);
  // The frame is only created in the browser, after this component listens: a design that says "ready" early is never missed (and the server draws just the splash).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const dataRef = useRef(data);
  const actionsRef = useRef(actions);
  const last = useRef(0);
  const cb = useRef({ onLinkClick, onSave, onMeeting, onState, onSize, onEscape });
  // Keep the latest values where the message listener can read them (declared first: it runs before the effects below).
  useEffect(() => {
    cb.current = { onLinkClick, onSave, onMeeting, onState, onSize, onEscape };
    dataRef.current = data;
    actionsRef.current = actions;
  });

  const stateRef = useRef<PackFrameState>(state);
  const change = useCallback((next: PackFrameState) => {
    // A frame that failed stays failed (a late "ready" from a broken page must not bring it back).
    if (stateRef.current === next || stateRef.current === "failed") return;
    stateRef.current = next;
    setState(next);
    cb.current.onState?.(next);
  }, []);

  const post = useCallback(() => {
    // The frame has an opaque origin, so the target origin cannot be named. Only the data object is ever sent.
    frame.current?.contentWindow?.postMessage({ type: "bench:data", data: dataRef.current }, "*");
  }, []);

  // A new file, a new start.
  useEffect(() => {
    const start = isPackUrl(url) ? "loading" : "failed";
    stateRef.current = start;
    setLoaded(false);
    setState(start);
  }, [url]);

  useEffect(() => {
    if (state === "failed") cb.current.onState?.("failed");
  }, [state]);

  // A missing file fails at once (the frame itself would show a 404 page that never says it is ready).
  useEffect(() => {
    if (!isPackUrl(url)) return;
    const ctl = new AbortController();
    fetch(url, { method: "HEAD", cache: "no-store", credentials: "omit", signal: ctl.signal })
      .then((r) => { if (!r.ok) change("failed"); })
      .catch(() => undefined);
    return () => ctl.abort();
  }, [url, change]);

  // The design must say it is ready soon after the file has loaded.
  useEffect(() => {
    if (state !== "loading") return;
    const id = window.setTimeout(() => change("failed"), loaded ? readyTimeoutMs : LOAD_LIMIT_MS);
    return () => window.clearTimeout(id);
  }, [state, loaded, readyTimeoutMs, change]);

  // New card data (the owner is typing in the editor): the design gets it again.
  useEffect(() => {
    if (state === "ready") post();
  }, [data, state, post]);

  // The opening again (a thumbnail comes into view, the visitor points at it, the preview's "play again" button).
  const firstReplay = useRef(replayKey);
  useEffect(() => {
    if (replayKey === firstReplay.current || state !== "ready") return;
    frame.current?.contentWindow?.postMessage({ type: "bench:replay" }, "*");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayKey]);

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      const win = frame.current?.contentWindow;
      if (!win || e.source !== win) return;
      const msg = parseChildMessage(e.data);
      if (!msg) return;
      if (msg.type === "ready") {
        change("ready");
        post();
        return;
      }
      if (msg.type === "escape") {
        cb.current.onEscape?.();
        return;
      }
      if (msg.type === "size") {
        cb.current.onSize?.(msg.height);
        return;
      }
      if (preview) return;
      // A design that asks again and again is ignored for a moment.
      const now = Date.now();
      if (now - last.current < 400) return;
      const a = actionsRef.current ? resolveAction(actionsRef.current, msg) : null;
      if (!a) return;
      last.current = now;
      if (a.kind === "save") {
        if (cb.current.onSave) cb.current.onSave();
        else download(a.href);
        return;
      }
      cb.current.onLinkClick?.(a.kind);
      if (a.href === MEETING_FORM_HREF) cb.current.onMeeting?.();
      else if (opensInNewTab(a.href)) window.open(a.href, "_blank", "noopener,noreferrer");
      else window.location.href = a.href;
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [preview, change, post]);

  if (state === "failed") {
    return <>{fallback ?? <div className={`${styles.frameWrap} ${className ?? ""}`} style={style}><Splash colors={colors} logoUrl={logoUrl} name={name} /></div>}</>;
  }

  return (
    <div className={`${styles.frameWrap} ${className ?? ""}`} style={style}>
      {state === "loading" && <Splash colors={colors} logoUrl={logoUrl} name={name} />}
      {mounted && <iframe
        ref={frame}
        className={styles.frame}
        src={url}
        title={title}
        sandbox={PACK_SANDBOX}
        referrerPolicy="no-referrer"
        allow=""
        tabIndex={preview ? -1 : undefined}
        aria-hidden={preview ? true : undefined}
        style={preview ? { pointerEvents: "none" } : undefined}
        onLoad={() => setLoaded(true)}
      />}
    </div>
  );
}

/** Shown while a design loads and as the empty thumbnail: a white page with the colour logo (or the company name) and the brand colour as a stripe. */
export function Splash({ colors, logoUrl, name, className, style }: { colors?: Partial<PackColors>; logoUrl?: string | null; name?: string; className?: string; style?: CSSProperties }) {
  const c = cleanColors(colors);
  const [broken, setBroken] = useState(false);
  return (
    <div className={`${styles.splash} ${className ?? ""}`} style={{ "--stripe": c.primary, ...style } as CSSProperties} aria-hidden="true">
      {logoUrl && !broken
        ? <img src={logoUrl} alt="" className={styles.splashLogo} onError={() => setBroken(true)} />
        : name ? <span className={styles.splashName}>{name}</span> : null}
    </div>
  );
}

/** The contact file as a download, for a frame used without the page's own save sheet. */
function download(href: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = "";
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}
