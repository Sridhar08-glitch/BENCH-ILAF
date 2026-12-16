"use client";

// Share > Embed: a save-contact button, a QR badge, a mini card or a link button for a website or an e-mail footer, with a live
// preview (the real badge page, loaded from the API) and three snippets to copy: an iframe, plain HTML for e-mail clients, a script tag.
import { Suspense, useMemo, useState } from "react";
import { Icon } from "@/components/Icon";
import { ToolCardPage, toolColours } from "@/components/app/ToolCard";
import { SkeletonBlocks, useToast } from "@/components/app/ui";
import { API_PUBLIC_URL } from "@/lib/config";
import { hrefFor } from "@/lib/card/href";
import {
  DEFAULT_OPTIONS, DIMENSIONS, badgeUrl, cleanAccent, emailSnippet, iframeSnippet, linkChoices, normaliseOptions, qrImageUrl, scriptSnippet,
  type EmbedCardInfo, type EmbedKind, type EmbedOptions, type EmbedShape, type EmbedSize, type EmbedTheme,
} from "@/lib/embed/snippets";
import { dirOf, tk, type MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import { copyText } from "@/lib/tools/clipboard";
import type { Card, WorkspaceDetail } from "@/lib/types";

export default function EmbedPage() {
  const { t } = useI18n();
  return (
    <Suspense fallback={<div className="view"><SkeletonBlocks rows={3} /></div>}>
      <ToolCardPage title={t("tools.embTitle")} sub={t("tools.embSub")}>
        {(card, ws, picker) => (
          <>
            {picker}
            <EmbedMaker key={card.id} card={card} ws={ws} />
          </>
        )}
      </ToolCardPage>
    </Suspense>
  );
}

const KINDS: { kind: EmbedKind; label: MessageKey; hint: MessageKey }[] = [
  { kind: "save", label: tk("tools.embKindSave"), hint: tk("tools.embKindSaveHint") },
  { kind: "qr", label: tk("tools.embKindQr"), hint: tk("tools.embKindQrHint") },
  { kind: "mini", label: tk("tools.embKindMini"), hint: tk("tools.embKindMiniHint") },
  { kind: "link", label: tk("tools.embKindLink"), hint: tk("tools.embKindLinkHint") },
];
const SIZES: { v: EmbedSize; label: MessageKey }[] = [{ v: "s", label: tk("tools.embSizeS") }, { v: "m", label: tk("tools.embSizeM") }, { v: "l", label: tk("tools.embSizeL") }];
const THEMES: { v: EmbedTheme; label: MessageKey }[] = [{ v: "auto", label: tk("tools.embThemeAuto") }, { v: "light", label: tk("tools.embThemeLight") }, { v: "dark", label: tk("tools.embThemeDark") }];
const SHAPES: { v: EmbedShape; label: MessageKey }[] = [{ v: "round", label: tk("tools.embShapeRound") }, { v: "square", label: tk("tools.embShapeSquare") }];
const SWATCHES = ["#FF6B35", "#3B82F6", "#10B981", "#8B5CF6", "#E11D48", "#111827"];

function EmbedMaker({ card, ws }: { card: Card; ws: WorkspaceDetail | undefined }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const cardAccent = cleanAccent(toolColours(card, ws).card.acc);
  const choices = useMemo(() => linkChoices(card.items), [card.items]);
  const [o, setO] = useState<EmbedOptions>(() => normaliseOptions({ ...DEFAULT_OPTIONS, accent: cardAccent, lang: card.language === "ar" || (card.language !== "en" && locale === "ar") ? "ar" : "en", item: choices[0] ?? "" }));
  const set = <K extends keyof EmbedOptions>(k: K, v: EmbedOptions[K]) => setO((p) => ({ ...p, [k]: v }));
  const live = card.status === "published";
  const noLink = o.kind === "link" && choices.length === 0;
  const opts = o.kind === "link" && !o.item && choices[0] ? { ...o, item: choices[0] } : o;

  const info: EmbedCardInfo = { code: card.public_code, name: card.name, title: card.title, photoUrl: card.photo_url, publicUrl: card.public_url };
  const linkItem = card.items.find((i) => i.on && i.kind === opts.item && i.value.trim());
  const linkHref = linkItem ? hrefFor(linkItem.kind, linkItem.value) ?? "" : "";
  const [w, h] = DIMENSIONS[opts.kind][opts.size];
  const src = badgeUrl(API_PUBLIC_URL, card.public_code, opts);
  const snippets: { id: string; name: MessageKey; hint: MessageKey; code: string }[] = [
    { id: "iframe", name: tk("tools.embIframe"), hint: tk("tools.embIframeHint"), code: iframeSnippet(API_PUBLIC_URL, info, opts) },
    { id: "email", name: tk("tools.embEmail"), hint: tk("tools.embEmailHint"), code: emailSnippet(API_PUBLIC_URL, info, opts, linkHref) },
    { id: "script", name: tk("tools.embScript"), hint: tk("tools.embScriptHint"), code: scriptSnippet(API_PUBLIC_URL, info, opts) },
  ];
  const stageBg = opts.theme === "dark" ? "#16181d" : opts.theme === "light" ? "#ffffff" : "var(--surface-2)";

  async function copy(code: string) {
    toast((await copyText(code)) ? t("tools.embCopied") : t("tools.embCopyFailed"));
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,420px),1fr))", gap: 20, alignItems: "start" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
        <div className="panel card">
          <div className="head"><h2><span className="chip"><Icon name="link" size="s" /></span>{t("tools.embKindLabel")}</h2></div>
          <div role="radiogroup" aria-label={t("tools.embKindLabel")} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10 }}>
            {KINDS.map((k) => (
              <label key={k.kind} style={{ border: `2px solid ${o.kind === k.kind ? "var(--orange)" : "var(--line)"}`, borderRadius: 14, padding: 12, cursor: "pointer", gap: 4, background: "var(--surface)" }}>
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <input className="chk" type="radio" name="embed-kind" checked={o.kind === k.kind} onChange={() => set("kind", k.kind)} />
                  <b>{t(k.label)}</b>
                </span>
                <span className="hint">{t(k.hint)}</span>
              </label>
            ))}
          </div>
          {o.kind === "link" && (
            choices.length === 0 ? (
              <div className="notice warn" role="status"><Icon name="alert" /><div className="grow">{t("tools.embItemNone")}</div></div>
            ) : (
              <label style={{ maxWidth: 320 }}>
                {t("tools.embItem")}
                <select value={opts.item} onChange={(e) => set("item", e.target.value)}>
                  {choices.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            )
          )}
        </div>

        <div className="panel card">
          <div className="head"><h2><span className="chip"><Icon name="palette" size="s" /></span>{t("tools.embOptions")}</h2></div>
          <Segment label={t("tools.embSize")} value={o.size} items={SIZES} onChange={(v) => set("size", v)} />
          <Segment label={t("tools.embTheme")} value={o.theme} items={THEMES} onChange={(v) => set("theme", v)} />
          <Segment label={t("tools.embShape")} value={o.shape} items={SHAPES} onChange={(v) => set("shape", v)} />
          <Segment label={t("tools.embLang")} value={o.lang} items={[{ v: "en" as const, label: tk("tools.embLangEn") }, { v: "ar" as const, label: tk("tools.embLangAr") }]} onChange={(v) => set("lang", v)} />
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="hint" style={{ marginBottom: 6 }}>{t("tools.embAccent")}</legend>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              {[cardAccent, ...SWATCHES.filter((s) => s !== cardAccent)].map((hex) => {
                const on = o.accent === hex;
                return (
                  <button key={hex} type="button" aria-pressed={on} aria-label={t("tools.embAccentUse", { name: hex })} title={hex} onClick={() => set("accent", hex)}
                    style={{ width: 32, height: 32, borderRadius: "50%", background: hex, border: "2px solid var(--surface)", boxShadow: `0 0 0 ${on ? 2 : 1}px ${on ? "var(--ink)" : "var(--line)"}`, cursor: "pointer", padding: 0 }} />
                );
              })}
              <input type="color" aria-label={t("tools.embAccentCustom")} title={t("tools.embAccentCustom")} value={o.accent.toLowerCase()} onChange={(e) => set("accent", cleanAccent(e.target.value))}
                style={{ width: 36, height: 32, padding: 0, border: "1px solid var(--line)", borderRadius: 8, background: "none", cursor: "pointer" }} />
            </div>
          </fieldset>
          <label style={{ maxWidth: 360 }}>
            {t("tools.embLabel")}
            <input value={o.label} maxLength={40} dir="auto" onChange={(e) => set("label", e.target.value)} />
            <span className="hint">{t("tools.embLabelHint")}</span>
          </label>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
        <div className="panel card">
          <div className="head"><h2><span className="chip"><Icon name="eye" size="s" /></span>{t("tools.embPreview")}</h2></div>
          {!live && <div className="notice warn" role="status"><Icon name="alert" /><div className="grow">{t("tools.embNotLive")}</div></div>}
          <div style={{ background: stageBg, border: "1px solid var(--line)", borderRadius: 12, padding: 18, overflowX: "auto", display: "flex", justifyContent: "center" }} dir={dirOf(opts.lang)} data-testid="embed-preview">
            {noLink ? null : (
              <iframe key={src} src={src} width={w} height={h} title={t("tools.embPreviewTitle")} style={{ border: 0, maxWidth: "100%", colorScheme: "normal" }} sandbox="allow-popups allow-popups-to-escape-sandbox" scrolling="no" referrerPolicy="no-referrer" />
            )}
          </div>
          <div className="hint">{t("tools.embPreviewNote")}</div>
        </div>

        <div className="panel card">
          <div className="head"><h2><span className="chip"><Icon name="copy" size="s" /></span>{t("tools.embSnippets")}</h2></div>
          {snippets.map((s) => (
            <div key={s.id} style={{ display: "grid", gap: 6 }}>
              <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
                <b>{t(s.name)}</b>
                <button type="button" className="btn sm" disabled={noLink} onClick={() => void copy(s.code)}><Icon name="copy" size="s" />{t("tools.embCopy")}</button>
              </div>
              <textarea readOnly rows={4} dir="ltr" value={noLink ? "" : s.code} aria-label={t("tools.embCodeAria", { name: t(s.name) })} onFocus={(e) => e.currentTarget.select()} style={{ fontFamily: "ui-monospace,Consolas,monospace", fontSize: 12 }} />
              <span className="hint">{t(s.hint)}</span>
            </div>
          ))}
        </div>

        <div className="panel card">
          <div className="head"><h2><span className="chip"><Icon name="qr" size="s" /></span>{t("tools.embQrImages")}</h2></div>
          <p className="hint" style={{ margin: 0 }}>{t("tools.embQrImagesHint")}</p>
          {(["png", "svg"] as const).map((f) => {
            const url = qrImageUrl(API_PUBLIC_URL, card.public_code, f, f === "png" ? 300 : 512);
            return (
              <div key={f} className="row" style={{ gap: 8, alignItems: "center" }}>
                <b style={{ minWidth: 90 }}>{t(f === "png" ? "tools.embPng" : "tools.embSvg")}</b>
                <input readOnly dir="ltr" value={url} aria-label={t(f === "png" ? "tools.embPng" : "tools.embSvg")} onFocus={(e) => e.currentTarget.select()} style={{ flex: 1, minWidth: 0 }} />
                <button type="button" className="btn ghost sm" onClick={() => void copy(url)}><Icon name="copy" size="s" />{t("tools.embCopy")}</button>
              </div>
            );
          })}
          <div className="hint">{t("tools.embCounted")}</div>
        </div>
      </div>
    </div>
  );
}

function Segment<T extends string>({ label, value, items, onChange }: { label: string; value: T; items: { v: T; label: MessageKey }[]; onChange: (v: T) => void }) {
  const { t } = useI18n();
  return (
    <div role="group" aria-label={label} style={{ display: "grid", gap: 6 }}>
      <span className="hint">{label}</span>
      <div className="seg" style={{ flexWrap: "wrap" }}>
        {items.map((i) => <button key={i.v} type="button" aria-pressed={value === i.v} onClick={() => onChange(i.v)}>{t(i.label)}</button>)}
      </div>
    </div>
  );
}
