"use client";

// For a card made "for my home business": a short tip about the extras a home business usually needs (each opens the pay screen with
// that extra ticked) and the business examples (baking, beauty, tailoring...) that fill the card with sample text, links, products and photos.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { ManageExtras } from "@/components/extras/ManageExtras";
import { commerceKeys } from "@/lib/api-commerce";
import { contentKeys } from "@/lib/api-content";
import { extrasApi, extrasKeys } from "@/lib/extras/api";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { tk } from "@/lib/i18n";
import { starterApi, starterAssetUrl, starterKeys, type StarterResult } from "@/lib/starter/api";
import type { EditorApi } from "../types";
import { PART_NOUN, addedParts, leftOut } from "./starter";
import s from "./design.module.css";

/** The extras a home business usually needs, with the name of the button that asks for each. */
const NEEDS = [
  { code: "products", label: tk("editor.biz.products") },
  { code: "booking", label: tk("editor.biz.booking") },
  { code: "gallery", label: tk("editor.biz.gallery") },
] as const;

export function BusinessPanel({ ed }: { ed: EditorApi }) {
  const { t, list } = useI18n();
  const qc = useQueryClient();
  const card = ed.card;
  const [manage, setManage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<StarterResult | null>(null);
  const kits = useQuery({ queryKey: starterKeys.business, queryFn: starterApi.businessList, staleTime: Infinity, retry: false });
  const ent = useQuery({ queryKey: extrasKeys.entitlements(card.id), queryFn: () => extrasApi.entitlements(card.id), retry: false });
  const missing = NEEDS.filter((n) => ent.data && !ent.data.extras[n.code]);

  async function use(key: string) {
    setBusy(key);
    setError(null);
    try {
      const r = await starterApi.applyBusiness(card.id, key);
      ed.applyCard?.(r.card);
      void qc.invalidateQueries({ queryKey: commerceKeys.products(card.id) });
      void qc.invalidateQueries({ queryKey: contentKeys.sections(card.id) });
      void qc.invalidateQueries({ queryKey: contentKeys.gallery(card.id) });
      void qc.invalidateQueries({ queryKey: ["commerce-access"] });
      setResult(r);
    } catch (e) {
      setError(apiErrorText(e, t, "editor.biz.failed"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className={s.starter} aria-labelledby="biz-head" data-testid="business-panel">
      <h4 id="biz-head" className={s.starterHead}><Icon name="home" size="s" />{t("editor.biz.head")}</h4>
      <div className="pane" style={{ gap: 10 }}>
        {ent.data && (
          missing.length === 0 ? (
            <p className="hint">{t("editor.biz.allOn")}</p>
          ) : (
            <>
              <p className="hint">{t("editor.biz.tip")}</p>
              <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                {missing.map((n) => (
                  <button key={n.code} type="button" className="btn ghost sm" onClick={() => setManage(n.code)}><Icon name="plus" size="s" />{t(n.label)}</button>
                ))}
              </div>
            </>
          )
        )}

        <b>{t("editor.biz.kitHead")}</b>
        <p className="hint">{t("editor.biz.kitHint")}</p>
        {kits.isError && <p className="hint">{t("editor.biz.failed")}</p>}
        {error && <p className={s.starterErr} role="alert">{error}</p>}
        <div style={{ display: "grid", gap: 8 }}>
          {(kits.data ?? []).map((k) => (
            <div key={k.key} className="row" style={{ alignItems: "center", gap: 10 }}>
              <span style={{ width: 44, height: 44, borderRadius: 8, overflow: "hidden", flex: "none", background: "var(--surface-2, #eee)" }}>
                {k.cover_url && /* eslint-disable-next-line @next/next/no-img-element */ <img src={starterAssetUrl(k.cover_url) ?? ""} alt="" width={44} height={44} style={{ objectFit: "cover", width: "100%", height: "100%" }} />}
              </span>
              <span className="grow" style={{ display: "grid" }}><b>{k.name}</b><small>{k.title}</small></span>
              <button type="button" className="btn sm" disabled={busy !== null} onClick={() => void use(k.key)}>
                {busy === k.key ? t("editor.biz.applying") : t("editor.biz.apply")}
              </button>
            </div>
          ))}
        </div>

        {result && (
          <div role="status" style={{ display: "grid", gap: 4 }}>
            <p className={s.starterOk}><Icon name="check" size="s" />{t("editor.biz.done")}</p>
            {addedParts(result).length > 0 && <p className="hint">{t("editor.starterAdded", { parts: list(addedParts(result).map((a) => t(PART_NOUN[a.part]))) })}</p>}
            {leftOut(result).length > 0 && <p className="hint">{t("editor.biz.left", { parts: list(leftOut(result).map((x) => t(PART_NOUN[x.part]))) })}</p>}
          </div>
        )}
      </div>
      {manage && <ManageExtras wsId={card.workspace_id} card={{ id: card.id, name: card.name }} focus={manage} onClose={() => { setManage(null); void qc.invalidateQueries({ queryKey: extrasKeys.entitlements(card.id) }); }} />}
    </section>
  );
}
