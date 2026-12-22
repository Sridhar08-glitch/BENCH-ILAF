"use client";

// The Contacts "Map" view: contacts that say where they were met, grouped by place. The analytics map shades whole countries from visit
// data and has no pins or zoom, so this is a list by place with a link to open a position on a map, not a drawn map.
import { Icon } from "@/components/Icon";
import { ErrorBox, SkeletonBlocks } from "@/components/app/ui";
import { EmptyState } from "@/components/guide/EmptyState";
import { useI18n } from "@/lib/i18n/client";
import { formatPosition, groupByPlace, hasPosition, mapLink } from "@/lib/scan/places";
import type { Lead } from "@/lib/types";
import ls from "./leads.module.css";

export function PlacesView({ rows, loading, error, total, onRetry, onOpen }: { rows: Lead[]; loading: boolean; error: unknown; total: number; onRetry: () => void; onOpen: (id: string) => void }) {
  const { t, number, date } = useI18n();
  if (loading) return <div className="panel card"><SkeletonBlocks rows={3} /></div>;
  if (error) return <div className="panel card"><ErrorBox error={error} onRetry={onRetry} /></div>;
  const groups = groupByPlace(rows);
  if (groups.length === 0) return <div className="panel card"><EmptyState title={t("contacts.mapEmpty")}>{t("contacts.mapEmptyText")}</EmptyState></div>;
  return (
    <div className="panel card">
      <div className="hint">{t("contacts.mapNote")}</div>
      {total > rows.length && <div className="hint">{t("contacts.mapMore", { n: number(rows.length) })}</div>}
      <ul className={ls.places}>
        {groups.map((g) => (
          <li key={g.key} className={ls.place}>
            <div className={ls.placeHead}>
              <h3 dir="auto"><Icon name="pin" size="s" /> {g.place || t("contacts.mapNoName")}</h3>
              <span className="pill">{t("contacts.count", { n: g.contacts.length })}</span>
            </div>
            {g.lat !== null && g.lng !== null && (
              <div className="hint">
                <bdi>{t("contacts.mapPosition", { pos: formatPosition(g.lat, g.lng) })}</bdi>{" "}
                <a href={mapLink(g.lat, g.lng)} target="_blank" rel="noopener noreferrer">{t("contacts.mapOpen")}</a>
              </div>
            )}
            <ul className={ls.placeContacts}>
              {g.contacts.map((c) => (
                <li key={c.id}>
                  <button type="button" className="linkbtn" onClick={() => onOpen(c.id)}><bdi>{c.name}</bdi></button>
                  <span className="hint"> {[c.company, date(c.met_at ?? c.created_at, { day: "numeric", month: "short" })].filter(Boolean).join(" · ")}{hasPosition(c) ? " · " : ""}{hasPosition(c) ? <Icon name="pin" size="s" /> : null}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}
