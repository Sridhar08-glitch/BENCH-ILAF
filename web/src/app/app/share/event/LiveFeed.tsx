"use client";

// Event mode: a live list of what people do with your cards. It asks the API every few seconds, only while this tab is open and in view.
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { api, ApiError, isUpgradeError } from "@/lib/api";
import { platformName } from "@/lib/card/catalogue";
import { countryName } from "@/lib/countries";
import { useI18n } from "@/lib/i18n/client";
import { tk, type MessageKey } from "@/lib/i18n";
import { LIVE_FIRST_LIMIT, LIVE_MAX_ROWS, LIVE_POLL_MS, flagOf, mergeLive, newIds, sinceOf, type LiveEvent, type LiveType } from "@/lib/live/feed";
import styles from "./event.module.css";

const TYPES: Record<LiveType, { icon: string; label: MessageKey }> = {
  view: { icon: "eye", label: tk("growth.liveView") },
  tap: { icon: "nfc", label: tk("growth.liveTap") },
  save: { icon: "adduser", label: tk("growth.liveSave") },
  link_click: { icon: "tap", label: tk("growth.liveClick") },
};
const SOURCES: Record<string, MessageKey> = { nfc: tk("analytics.srcNfc"), qr: tk("analytics.srcQr"), link: tk("analytics.srcLink"), email: tk("analytics.srcEmail"), embed: tk("analytics.srcEmbed") };

export function LiveFeed({ ws }: { ws: string }) {
  const { t, number, locale, relative } = useI18n();
  const [rows, setRows] = useState<LiveEvent[]>([]);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [locked, setLocked] = useState(false);
  const [trouble, setTrouble] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [visible, setVisible] = useState(true);
  const [, tick] = useState(0);
  const rowsRef = useRef<LiveEvent[]>([]);

  useEffect(() => {
    const on = () => setVisible(document.visibilityState !== "hidden");
    on();
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);

  useEffect(() => {
    if (!ws || locked || !visible) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const answer = await api.liveFeed(ws, sinceOf(rowsRef.current), LIVE_FIRST_LIMIT);
        if (!alive) return;
        const merged = mergeLive(rowsRef.current, answer.events ?? [], LIVE_MAX_ROWS);
        const added = newIds(rowsRef.current, merged);
        const first = rowsRef.current.length === 0;
        rowsRef.current = merged;
        setRows(merged);
        setFresh(first ? new Set() : added);
        setTrouble(false);
        setLoaded(true);
      } catch (e) {
        if (!alive) return;
        if (isUpgradeError(e) || (e instanceof ApiError && e.status === 403)) {
          setLocked(true);
          setLoaded(true);
          return;
        }
        setTrouble(true);
        setLoaded(true);
      }
      if (alive) timer = setTimeout(() => void poll(), LIVE_POLL_MS);
    }
    void poll();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [ws, locked, visible]);

  // "3 seconds ago" keeps moving between polls.
  useEffect(() => {
    if (!visible || rows.length === 0) return;
    const id = setInterval(() => tick((n) => n + 1), 10_000);
    return () => clearInterval(id);
  }, [visible, rows.length]);

  if (locked) {
    return <div className="notice" role="status"><Icon name="lock" /><div className="grow"><b>{t("growth.liveLockedTitle")}</b>{t("growth.liveLockedText")}</div></div>;
  }
  const running = visible && !trouble;
  return (
    <div className="stack" style={{ gap: 12 }} data-testid="live-feed">
      <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
        <span className={`pill ${styles.liveHead}`}>
          <span className={`${styles.liveDots} ${running ? "" : styles.paused}`} aria-hidden="true"><i /><i /><i /></span>
          <b>{running ? t("growth.liveOn") : visible ? t("growth.liveRetry") : t("growth.livePaused")}</b>
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="hint" role="status">{loaded ? t("growth.liveEmpty") : t("growth.liveWaiting")}</p>
      ) : (
        <ul className={styles.liveRows} aria-live="off" aria-label={t("growth.liveHead")}>
          {rows.map((e) => {
            const info = TYPES[e.type] ?? TYPES.view;
            const place = e.country ? countryName(e.country, locale) : "";
            const flag = flagOf(e.country);
            const what = e.type === "link_click" && e.kind ? `${t(info.label)}: ${platformName(e.kind, t)}` : t(info.label);
            const src = e.source && SOURCES[e.source] ? t(SOURCES[e.source]) : "";
            const more = (e.count ?? 1) > 1 ? ` x${number(e.count ?? 1)}` : "";
            return (
              <li key={String(e.id)} className={`${styles.liveRow} ${fresh.has(String(e.id)) ? styles.fresh : ""}`}>
                <span className={styles.liveIcon}><Icon name={info.icon} size="s" /></span>
                <div className={styles.liveBody}>
                  <b dir="auto">{e.card_name}</b>
                  <div className="hint" dir="auto">{[what + more, src, place ? `${flag ? flag + " " : ""}${place}` : ""].filter(Boolean).join(" - ")}</div>
                </div>
                <time className={styles.liveWhen} dateTime={e.at}>{relative(e.at)}</time>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
