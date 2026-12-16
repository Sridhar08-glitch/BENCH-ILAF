"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { BrandDots } from "./BrandDots";
import { matchDestinations, type Destination } from "./palette";
import { useI18n } from "@/lib/i18n/client";

/**
 * The "jump to" search (Ctrl or Cmd + K, or the search button in the top bar): type plain words such as "domain" or "invite" and land
 * on the screen. Arrow keys choose, Enter opens, Escape closes; focus stays in the field while the list is driven with
 * aria-activedescendant, and returns to what had focus before. A screen the plan does not include is listed with a lock.
 */
export function CommandPalette({ open, onClose, destinations, isLocked, onGo }: {
  open: boolean;
  onClose: () => void;
  destinations: Destination[];
  isLocked: (d: Destination) => boolean;
  onGo: (href: string) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const before = useRef<HTMLElement | null>(null);
  const uid = useId();

  const matches = useMemo(() => matchDestinations(destinations, query, t), [destinations, query, t]);

  useEffect(() => {
    if (!open) return;
    before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery("");
    setIndex(0);
    // the field is mounted by now; focus it after the first paint so a screen reader announces the dialog first
    const id = window.setTimeout(() => input.current?.focus(), 0);
    return () => {
      window.clearTimeout(id);
      before.current?.focus?.();
    };
  }, [open]);

  useEffect(() => setIndex(0), [query]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index]);

  if (!open) return null;

  const go = (m: (typeof matches)[number] | undefined) => {
    if (!m) return;
    onClose();
    onGo(m.dest.href);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => Math.min(matches.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Home" && e.ctrlKey) {
      setIndex(0);
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(matches[index]);
    } else if (e.key === "Tab") {
      // the dialog has one field and one close button: keep focus inside
      e.preventDefault();
      (e.shiftKey || document.activeElement !== input.current ? input.current : document.querySelector<HTMLElement>(".palbox .palclose"))?.focus();
    }
  };

  const listId = `${uid}-list`;
  return (
    <div className="palscrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palbox" role="dialog" aria-modal="true" aria-label={t("shell.palTitle")} onKeyDown={onKey}>
        <div className="palhead">
          <Icon name="search" />
          <input
            ref={input}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={matches[index] ? `${uid}-o${index}` : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            placeholder={t("shell.palPlaceholder")}
            aria-label={t("shell.palTitle")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="button" className="x palclose" aria-label={t("shell.palClose")} onClick={onClose}>
            <Icon name="x2" size="s" />
          </button>
        </div>
        <ul id={listId} ref={list} role="listbox" aria-label={t("shell.palTitle")}>
          {matches.map((m, i) => {
            const locked = isLocked(m.dest);
            return (
              <li key={m.dest.id} id={`${uid}-o${i}`} data-i={i} role="option" aria-selected={i === index} className={i === index ? "on" : undefined} onMouseMove={() => setIndex(i)} onClick={() => go(m)}>
                <Icon name={m.dest.icon} />
                <b>{t(m.dest.label)}</b>
                {m.dest.where && <span className="trail">{t(m.dest.where)}</span>}
                {locked && (
                  <span className="pill accent" title={t("billing.entLockedNav")}>
                    <Icon name="lock" size="s" />
                    {t("shell.palLocked")}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {matches.length === 0 && <p className="palempty">{t("shell.palEmpty")}</p>}
        <div className="palfoot">
          <BrandDots />
          <span>{t("shell.palHint")}</span>
          <span className="sr-only" role="status" aria-live="polite">{t("shell.palResults", { n: matches.length })}</span>
        </div>
      </div>
    </div>
  );
}
