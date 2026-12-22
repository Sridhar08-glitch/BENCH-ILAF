"use client";

// "People you may know" on Home: up to three suggestions with the reasons as short chips and a Connect button.
// The card hides itself when the network is switched off, when the API says so (404) and when there is nobody to suggest.
import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BrandDots } from "@/components/app/BrandDots";
import { useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { Icon } from "@/components/Icon";
import { useFlags } from "@/lib/flags";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { netApi } from "@/lib/network/api";
import { partnershipsApi } from "@/lib/partnerships/api";
import { reasonKeys } from "@/lib/partnerships/helpers";
import { Photo } from "./shared";
import s from "@/components/events/events.module.css";

export const SUGGESTION_LIMIT = 3;

export function SuggestedConnections() {
  const { current } = useWs();
  const on = useFlags(current.id).network === true;
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["network", "suggestions"], queryFn: partnershipsApi.suggestions, enabled: on, retry: false, staleTime: 60_000 });
  const rows = (q.data?.results ?? []).slice(0, SUGGESTION_LIMIT);
  if (!on || q.isError || rows.length === 0) return null;

  async function connect(cardId: string, name: string) {
    setBusy(cardId);
    try {
      await netApi.connect(cardId);
      setSent((x) => new Set(x).add(cardId));
      toast(t("network.requestDone", { name }));
      void qc.invalidateQueries({ queryKey: ["network", "connections"] });
    } catch (e) {
      toast(apiErrorText(e, t));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel card" aria-labelledby="sg-title" data-testid="suggested-connections">
      <div className="head">
        <h2 id="sg-title"><BrandDots size="s" />{t("network.sgTitle")}</h2>
        <Link className="btn ghost sm" href="/app/discover">{t("network.sgSeeAll")}</Link>
      </div>
      <div className={s.sug}>
        {rows.map((p) => {
          const sub = [p.title, p.company].filter(Boolean).join(" · ");
          const chips = reasonKeys(p.reasons);
          const done = sent.has(p.card_id);
          return (
            <div key={p.card_id} className={s.sugRow}>
              <Photo name={p.name} url={p.photo_url} />
              <span className={s.sugText}>
                <b dir="auto">{p.name}</b>
                {sub && <small dir="auto">{sub}</small>}
                {chips.length > 0 && <span className={s.chips}>{chips.map((k) => <span key={k} className={s.chip}>{t(k)}</span>)}</span>}
              </span>
              <button type="button" className="btn sm" disabled={done || busy === p.card_id} onClick={() => void connect(p.card_id, p.name)}>
                {done ? <><Icon name="check" size="s" />{t("network.sgRequested")}</> : <><Icon name="adduser" size="s" />{t("network.connect")}</>}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
