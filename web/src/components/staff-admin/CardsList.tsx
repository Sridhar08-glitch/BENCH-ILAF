"use client";

// Every card, newest first, without typing: thumbnail rows, status chips with counts and paging.
// The search text comes from the page's search box and narrows the same list.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ErrorBox, SkeletonBlocks } from "@/components/app/ui";
import { tk, type MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import { sa } from "@/lib/staff-admin/api";
import { CARD_CHIPS, cardPages, cardsQuery } from "@/lib/staff-admin/cards";

const CHIP_KEYS: Record<string, MessageKey> = { "": tk("staff.cards.all"), active: tk("staff.co.stActive"), reported: tk("staff.cards.reported"), suspended: tk("staff.co.stSuspended"), draft: tk("staff.cards.draft") };
import styles from "./CardsList.module.css";
import { StaffCardThumb } from "./StaffCardThumb";
import { NoRows, Pill } from "./ui";

export default function CardsList({ term, onOpen }: { term: string; onOpen: (id: string) => void }) {
  const { t, number } = useI18n();
  const [status, setStatus] = useState("");
  const [pageOf, setPageOf] = useState<{ key: string; page: number }>({ key: "", page: 1 });
  const key = `${term}|${status}`;
  const page = pageOf.key === key ? pageOf.page : 1;
  const q = useQuery({ queryKey: ["staff-cards", term, status, page], queryFn: () => sa.cards(cardsQuery({ q: term, status, page })), placeholderData: (prev) => prev });
  const data = q.data;
  const pages = data ? cardPages(data.count) : 1;
  /** The status word on a row: suspended (by staff or by the company), reported, active or draft. */
  const tagOf = (c: { status: string; staff_hold: boolean; open_reports: number }): { text: string; tone: "ok" | "warn" | "bad" } => {
    if (c.status === "suspended") return { text: c.staff_hold ? t("staff.co.stSuspended") : t("staff.cards.suspendedByCompany"), tone: "bad" };
    if (c.open_reports > 0) return { text: t("staff.cards.reportedN", { n: number(c.open_reports) }), tone: "warn" };
    return c.status === "published" ? { text: t("staff.co.stActive"), tone: "ok" } : { text: t("staff.cards.draft"), tone: "warn" };
  };
  const range = (offset: number, shown: number, count: number) => (count === 0 || shown === 0 ? t("staff.pe.zeroResults") : t("staff.pe.range", { from: number(offset + 1), to: number(offset + shown), count: number(count) }));

  return (
    <section style={{ display: "grid", gap: 10 }} aria-labelledby="cards-heading">
      <h2 id="cards-heading" style={{ fontSize: 16 }}>{t("staff.co.hCards")}</h2>
      <div className={styles.chips} role="group" aria-label={t("staff.cards.filterByStatus")}>
        {CARD_CHIPS.map((c) => (
          <button key={c.key || "all"} type="button" className={`btn sm ${c.key === status ? "" : "ghost"}`} aria-pressed={c.key === status} onClick={() => setStatus(c.key)}>
            {(() => { const n = data?.status_counts?.[c.count]; const label = t(CHIP_KEYS[c.key] ?? CHIP_KEYS[""]); return n == null ? label : `${label} (${number(n)})`; })()}
          </button>
        ))}
      </div>

      {q.isLoading && <SkeletonBlocks rows={3} />}
      {!q.isLoading && (q.error || !data) && <ErrorBox error={q.error} onRetry={() => void q.refetch()} />}
      {data && (data.results.length === 0
        ? <NoRows>{term || status ? t("staff.cards.noMatch") : t("staff.cards.noneYet")}</NoRows>
        : (
          <>
            <ul className={`panel ${styles.list}`} aria-label={t("staff.co.hCards")}>
              {data.results.map((c) => {
                const tag = tagOf(c);
                return (
                  <li key={c.id}>
                    <button type="button" className={styles.row} onClick={() => onOpen(c.id)} aria-label={t("staff.cards.openCard", { name: c.name || t("staff.pe.noName") })}>
                      <span className={styles.thumb}><StaffCardThumb card={c} width={84} /></span>
                      <span className={styles.body}>
                        <span className={styles.name}><b>{c.name || t("staff.pe.noName")}</b><Pill tone={tag.tone}>{tag.text}</Pill></span>
                        <span className={styles.small}>{[c.title, c.workspace_name].filter(Boolean).join(" · ")}</span>
                        <span className={styles.mono}>{c.public_url.replace(/^https?:\/\//, "")}</span>
                        <span className={styles.small}>{c.owner ? `${t("staff.pe.owner")}: ${c.owner.full_name || c.owner.email}${c.owner.full_name ? ` · ${c.owner.email}` : ""}` : t("staff.cards.noOwner")}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className={styles.foot}>
              <span className="hint" aria-live="polite">{range(data.offset, data.results.length, data.count)}</span>
              <span className="row">
                <button type="button" className="btn ghost sm" disabled={page <= 1} onClick={() => setPageOf({ key, page: page - 1 })}>{t("staff.cards.previous")}</button>
                <span className="hint">{t("staff.pe.pageOf", { page: number(Math.min(page, pages)), pages: number(pages) })}</span>
                <button type="button" className="btn ghost sm" disabled={page >= pages} onClick={() => setPageOf({ key, page: page + 1 })}>{t("staff.cards.next")}</button>
              </span>
            </div>
          </>
        ))}
    </section>
  );
}
