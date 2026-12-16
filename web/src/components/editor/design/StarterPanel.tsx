"use client";

// "Start from this design's sample content": the Finish step offers the photos, text, links and products that belong to a page style.
// The owner picks the parts, confirms the replacement on the page itself, and then edits everything in the usual tabs.
import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { commerceKeys } from "@/lib/api-commerce";
import { contentKeys } from "@/lib/api-content";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { starterApi, starterAssetUrl, starterKeys, type StarterKit, type StarterKitSummary, type StarterPart, type StarterResult } from "@/lib/starter/api";
import type { EditorApi } from "../types";
import { PART_LABEL, PART_NOUN, addedParts, availableParts, buildRequest, counts, leftOut, needsPlan, normaliseParts, skipText, togglePart } from "./starter";
import s from "./design.module.css";

type Stage = "pick" | "confirm" | "done";

/** Shows the panel only for a page style that has a kit. The list of kits is fetched once and kept. */
export function StarterPanel({ ed, top }: { ed: EditorApi; top: number }) {
  const list = useQuery({ queryKey: starterKeys.list, queryFn: starterApi.list, staleTime: Infinity, retry: false });
  const summary = list.data?.find((k) => k.top === top);
  if (!summary) return null;
  return <StarterBox key={top} ed={ed} summary={summary} />;
}

function StarterBox({ ed, summary }: { ed: EditorApi; summary: StarterKitSummary }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const kitQ = useQuery({ queryKey: starterKeys.kit(summary.top), queryFn: () => starterApi.kit(summary.top), staleTime: 5 * 60_000, retry: false });
  const kit = kitQ.data ?? null;
  const available = availableParts(kit ?? summary);
  const [chosen, setChosen] = useState<StarterPart[]>(() => availableParts(summary));
  const selected = normaliseParts(chosen, available);
  const [stage, setStage] = useState<Stage>("pick");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<StarterResult | null>(null);

  async function apply() {
    const body = buildRequest(summary.top, selected, available);
    if (!body) return;
    setBusy(true);
    setError(null);
    try {
      const r = await starterApi.apply(ed.card.id, body.top, body.parts);
      ed.applyCard?.(r.card);
      void qc.invalidateQueries({ queryKey: commerceKeys.products(ed.card.id) });
      void qc.invalidateQueries({ queryKey: contentKeys.sections(ed.card.id) });
      void qc.invalidateQueries({ queryKey: contentKeys.gallery(ed.card.id) });
      void qc.invalidateQueries({ queryKey: ["commerce-access"] });
      setResult(r);
      setStage("done");
    } catch (e) {
      setError(apiErrorText(e, t, "editor.starterFailed"));
      setStage("pick");
    } finally {
      setBusy(false);
    }
  }

  return (
    <StarterView
      summary={summary}
      kit={kit}
      kitFailed={kitQ.isError}
      kitLoading={kitQ.isLoading}
      available={available}
      selected={selected}
      stage={stage}
      busy={busy}
      error={error}
      result={result}
      onToggle={(p) => setChosen(togglePart(selected, p, available))}
      onUse={() => setStage("confirm")}
      onConfirm={() => void apply()}
      onBack={() => setStage("pick")}
      onAgain={() => { setResult(null); setStage("pick"); }}
    />
  );
}

export interface StarterViewProps {
  summary: StarterKitSummary;
  kit: StarterKit | null;
  kitFailed?: boolean;
  kitLoading?: boolean;
  available: readonly StarterPart[];
  selected: readonly StarterPart[];
  stage: Stage;
  busy: boolean;
  error: string | null;
  result: StarterResult | null;
  onToggle: (part: StarterPart) => void;
  onUse: () => void;
  onConfirm: () => void;
  onBack: () => void;
  onAgain: () => void;
}

/** The panel without any loading: everything it shows comes in through props. */
export function StarterView(p: StarterViewProps) {
  const { t, number, list } = useI18n();
  const n = counts(p.kit ?? p.summary);
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

  return (
    <section className={s.starter} aria-labelledby="starter-head" data-stage={p.stage}>
      <h4 id="starter-head" className={s.starterHead}><Icon name="gem" size="s" />{t("editor.starterHead")}</h4>

      {p.stage === "done" && p.result ? (
        <div className="pane" style={{ gap: 8 }}>
          <p className={s.starterOk} role="status"><Icon name="check" size="s" />{t("editor.starterDoneHead")}</p>
          {addedParts(p.result).length > 0 && (
            <p className="hint">{t("editor.starterAdded", { parts: list(addedParts(p.result).map((a) => t(PART_NOUN[a.part]))) })}</p>
          )}
          {leftOut(p.result).length > 0 && (
            <div className={s.starterSkip}>
              <b>{t("editor.starterSkipHead")}</b>
              <ul>
                {leftOut(p.result).map((x) => (
                  <li key={x.part}>
                    {t(skipText(x.reason), { part: cap(t(PART_NOUN[x.part])) })}
                    {needsPlan(x.reason) && <> <Link href="/app/billing">{t("shell.seePlans")}</Link></>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="hint">{t("editor.starterDoneHint")}</p>
          <div><button type="button" className="btn ghost sm" onClick={p.onAgain}>{t("editor.starterAgain")}</button></div>
        </div>
      ) : (
        <div className="pane" style={{ gap: 10 }}>
          <p className="hint">{t("editor.starterHint")}</p>
          {p.kitLoading && <p className="hint" role="status">{t("editor.starterLoading")}</p>}
          {p.kitFailed && <p className="hint">{t("editor.starterLoadFailed")}</p>}
          {p.error && <p className={s.starterErr} role="alert">{p.error}</p>}

          <fieldset className={s.starterParts} disabled={p.busy || p.stage === "confirm"}>
            <legend>{t("editor.starterContains")}</legend>
            {p.available.map((part) => (
              <label key={part} className={s.starterPart}>
                <input type="checkbox" checked={p.selected.includes(part)} onChange={() => p.onToggle(part)} />
                <span className={s.starterThumbs} aria-hidden="true">
                  <Thumbs part={part} kit={p.kit} />
                </span>
                <span className={s.starterLabel}>
                  {t(PART_LABEL[part], { n: number(part === "links" ? n.links : part === "products" ? n.products : n.gallery) })}
                  {part === "text" && p.kit && <small>{[p.kit.name, p.kit.title].filter(Boolean).join(", ")}</small>}
                </span>
              </label>
            ))}
          </fieldset>

          {p.stage === "confirm" ? (
            <div className={s.starterConfirm} role="group" aria-label={t("editor.starterConfirm")}>
              <p role="alert">{t("editor.starterWarn", { parts: list(p.selected.map((x) => t(PART_NOUN[x]))) })}</p>
              <div className="row">
                <button type="button" className="btn accent" disabled={p.busy} onClick={p.onConfirm}>{p.busy ? t("editor.starterApplying") : t("editor.starterConfirm")}</button>
                <button type="button" className="btn ghost" disabled={p.busy} onClick={p.onBack}>{t("editor.starterBack")}</button>
              </div>
            </div>
          ) : (
            <div>
              <button type="button" className="btn" disabled={p.selected.length === 0} onClick={p.onUse}>{t("editor.starterUse")}</button>
              {p.selected.length === 0 && <span className="hint" style={{ marginInlineStart: 10 }}>{t("editor.starterNoParts")}</span>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** A few small pictures that show what a part holds (only when the preview has loaded). */
function Thumbs({ part, kit }: { part: StarterPart; kit: StarterKit | null }) {
  if (!kit) return <i className={s.starterBlank} />;
  if (part === "cover") return <Pic url={kit.cover_url} wide />;
  if (part === "photo") return <Pic url={kit.photo_url} round />;
  if (part === "products") return <>{kit.products.slice(0, 3).map((x, i) => <Pic key={i} url={x.image_url} />)}</>;
  if (part === "gallery") return <>{kit.gallery_urls.slice(0, 3).map((u, i) => <Pic key={i} url={u} />)}</>;
  return <Icon name={part === "links" ? "link" : "user"} size="s" />;
}

function Pic({ url, wide, round }: { url: string | null; wide?: boolean; round?: boolean }) {
  const src = starterAssetUrl(url);
  return <span className={`${s.starterPic} ${wide ? s.starterWide : ""} ${round ? s.starterRound : ""}`}>{src ? <img src={src} alt="" loading="lazy" /> : null}</span>;
}
