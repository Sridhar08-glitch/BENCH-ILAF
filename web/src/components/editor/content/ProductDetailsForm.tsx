"use client";

// The detail part of a product's form: the long text, up to six pictures (with a cover), option groups (colour, size, text)
// with extra prices, stock and a linked picture, the order limits, the seller's code and a live preview of the popup.
import { FloatField } from "@/components/ui/FloatField";
import { useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { ProductDialog } from "@/components/commerce/ProductDialog";
import { useToast } from "@/components/app/ui";
import { commerceApi, type Product } from "@/lib/api-commerce";
import {
  MAX_GROUPS, MAX_IMAGES, MAX_LONG, MAX_VALUES, cleanDelta, cleanOptionStock, cleanQtyField, moveItem, newGroup, newValue, optionIssues, qtyRangeBad,
  retypeGroup, 
} from "@/lib/commerce/product-form";
import { kindOf } from "@/lib/commerce/digital";
import { OPTION_TYPES, normaliseHex, type OptionGroup, type OptionType, type OptionValue, type ProductDetail, type ProductImage } from "@/lib/commerce/product-options";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { tk, type MessageKey } from "@/lib/i18n";
import { IMAGE_ACCEPT, isAllowedImage } from "@/lib/images";
import { CountedField } from "./SectionTitle";
import d from "./product-details.module.css";

const MAX_IMAGE = 8 * 1024 * 1024;
const TYPE_NAME: Record<OptionType, MessageKey> = { colour: tk("commerce.pfTypeColour"), size: tk("commerce.pfTypeSize"), text: tk("commerce.pfTypeText") };

/** The popup's view of a product as the editor holds it. */
export function toDetail(p: Product): ProductDetail {
  return {
    id: p.id, title: p.title || "", description: p.description, long_description: p.long_description ?? "", price: p.price, currency: p.currency, image_url: p.image_url,
    kind: p.kind, duration_days: p.duration_days, file_name: p.file?.name, file_size: p.file?.size,
    badge: p.badge, stock: p.stock, sold_out: p.stock !== null && p.stock <= 0, images: p.images ?? [], options: p.options ?? [], min_qty: p.min_qty ?? null, max_qty: p.max_qty ?? null, sku: p.sku ?? "",
  };
}

interface Props {
  cardId: string;
  draft: Product;
  disabled: boolean;
  /** Change a field and save it after a short pause. */
  edit: (patch: Partial<Product>) => void;
  /** Change a field on screen only (the server already has it, or it is not valid yet). */
  local: (patch: Partial<Product>) => void;
}

export function ProductDetailsForm({ cardId, draft, disabled, edit, local }: Props) {
  const { t, number } = useI18n();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [minText, setMinText] = useState(draft.min_qty ? String(draft.min_qty) : "");
  const [maxText, setMaxText] = useState(draft.max_qty ? String(draft.max_qty) : "");
  const images = draft.images ?? [];
  // Digital goods and memberships have no choices and are one per order.
  const physical = kindOf(draft) === "physical";
  const groups = useMemo(() => draft.options ?? [], [draft.options]);
  const issues = useMemo(() => optionIssues(groups), [groups]);

  // ------------------------------------------------------------ pictures
  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setBusy(true);
    let list = images;
    try {
      for (const file of Array.from(files)) {
        if (list.length >= MAX_IMAGES) {
          toast(t("commerce.pfTooMany", { max: number(MAX_IMAGES) }));
          break;
        }
        if (!isAllowedImage(file)) {
          toast(t("common.useImage"));
          continue;
        }
        if (file.size > MAX_IMAGE) {
          toast(t("editor.pictureTooLarge", { mb: number(MAX_IMAGE / (1024 * 1024)) }));
          continue;
        }
        const img = await commerceApi.addProductImage(cardId, draft.id, file);
        list = [...list, img];
        local({ images: list, image_url: list[0]?.url ?? null });
      }
    } catch (e) {
      toast(apiErrorText(e, t, "commerce.saveFailed"));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }
  /** The API answers with the whole list in its new order (the first one is the cover). */
  async function change(call: () => Promise<ProductImage[]>) {
    try {
      const next = await call();
      local({ images: next, image_url: next[0]?.url ?? null, options: groups.map((g) => ({ ...g, values: g.values.map((v) => (v.image_id && !next.some((x) => x.id === v.image_id) ? { ...v, image_id: null } : v)) })) });
    } catch (e) {
      toast(apiErrorText(e, t, "commerce.saveFailed"));
    }
  }
  const reorder = (next: ProductImage[]) => change(() => commerceApi.reorderProductImages(cardId, draft.id, next.map((i) => i.id)));
  const makeCoverOf = (img: ProductImage) => change(() => commerceApi.makeProductCover(cardId, draft.id, img.id));
  const removeImage = (img: ProductImage) => change(() => commerceApi.deleteProductImage(cardId, draft.id, img.id));

  // ------------------------------------------------------------ options
  function setGroups(next: OptionGroup[]) {
    if (optionIssues(next).length === 0) edit({ options: next });
    else local({ options: next });
  }
  const setGroup = (gi: number, patch: Partial<OptionGroup>) => setGroups(groups.map((g, i) => (i === gi ? { ...g, ...patch } : g)));
  const setValue = (gi: number, vi: number, patch: Partial<OptionValue>) =>
    setGroups(groups.map((g, i) => (i === gi ? { ...g, values: g.values.map((v, j) => (j === vi ? { ...v, ...patch } : v)) } : g)));

  // ------------------------------------------------------------ limits
  const minParsed = cleanQtyField(minText);
  const maxParsed = cleanQtyField(maxText);
  const rangeBad = minParsed !== undefined && maxParsed !== undefined && qtyRangeBad(minParsed, maxParsed);

  const issueText = (i: ReturnType<typeof optionIssues>[number]): string =>
    t(i.kind === "groupName" ? "commerce.pfIssueGroupName" : i.kind === "groupDuplicate" ? "commerce.pfIssueGroupDup" : i.kind === "valueLabel" ? "commerce.pfIssueValueLabel" : i.kind === "valueDuplicate" ? "commerce.pfIssueValueDup" : "commerce.pfIssueHex");
  const issueKeys = Array.from(new Set(issues.map((i) => i.kind)));

  const previewKey = JSON.stringify([draft.price, draft.currency, draft.title, draft.badge, draft.long_description, draft.description, images, groups, draft.min_qty, draft.max_qty, draft.stock, draft.sku]);

  return (
    <fieldset className={d.details}>
      <legend>{t("commerce.pfDetails")}</legend>

      <CountedField label={t("commerce.pfLong")} value={draft.long_description ?? ""} max={MAX_LONG} multiline disabled={disabled} hint={t("commerce.pfLongHint")} onChange={(v) => edit({ long_description: v })} />

      {/* ---- pictures */}
      <div className={d.block}>
        <div className={d.head}>
          <b id={`pf-pics-${draft.id}`}>{t("commerce.pfImages")}</b>
          <span className="hint">{t("commerce.pfImagesCount", { n: number(images.length), max: number(MAX_IMAGES) })}</span>
        </div>
        <ul className={d.pics} aria-labelledby={`pf-pics-${draft.id}`}>
          {images.map((img, i) => (
            <li key={img.id} className={d.pic} data-cover={i === 0}>
              <img src={img.url} alt={t("commerce.pfPicture", { n: number(i + 1) })} />
              {i === 0 && <span className={d.coverTag}>{t("commerce.pfCover")}</span>}
              <span className={d.picBtns}>
                <button type="button" disabled={disabled || i === 0} onClick={() => void reorder(moveItem(images, i, i - 1))} aria-label={t("commerce.pfMoveEarlier")} title={t("commerce.pfMoveEarlier")}><Icon name="chev" size="s" className={d.flipStart} /></button>
                <button type="button" disabled={disabled || i === images.length - 1} onClick={() => void reorder(moveItem(images, i, i + 1))} aria-label={t("commerce.pfMoveLater")} title={t("commerce.pfMoveLater")}><Icon name="chev" size="s" className={d.flipEnd} /></button>
                <button type="button" disabled={disabled || i === 0} onClick={() => void makeCoverOf(img)} aria-label={t("commerce.pfMakeCover")} title={t("commerce.pfMakeCover")}><Icon name="star" size="s" /></button>
                <button type="button" disabled={disabled} onClick={() => void removeImage(img)} aria-label={t("commerce.pfRemovePic", { n: number(i + 1) })} title={t("commerce.pfRemovePic", { n: number(i + 1) })}><Icon name="trash" size="s" /></button>
              </span>
            </li>
          ))}
          {images.length < MAX_IMAGES && (
            <li>
              <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} multiple hidden onChange={(e) => void onFiles(e.target.files)} />
              <button type="button" className={d.add} disabled={disabled || busy} onClick={() => fileRef.current?.click()}>
                <Icon name="upload" />
                <span>{busy ? t("editor.uploading") : t("commerce.pfAddImages")}</span>
              </button>
            </li>
          )}
        </ul>
        <span className="hint">{t("commerce.pfImagesHint", { max: number(MAX_IMAGES) })}</span>
      </div>

      {physical && (<>
      {/* ---- options */}
      <div className={d.block}>
        <div className={d.head}>
          <b>{t("commerce.pfOptions")}</b>
        </div>
        <span className="hint">{t("commerce.pfOptionsHint")}</span>
        {groups.map((g, gi) => (
          <div key={gi} className={d.group} data-group={gi}>
            <div className={d.groupTop}>
              <FloatField label={t("commerce.pfGroupName")}>
                <input dir="auto" value={g.name} maxLength={40} disabled={disabled} placeholder={t("commerce.pfGroupNamePh")} onChange={(e) => setGroup(gi, { name: e.target.value })} />
              </FloatField>
              <FloatField label={t("commerce.pfGroupType")}>
                <select value={g.type} disabled={disabled} onChange={(e) => setGroups(groups.map((x, i) => (i === gi ? retypeGroup(x, e.target.value as OptionType) : x)))}>
                  {OPTION_TYPES.map((o) => <option key={o} value={o}>{t(TYPE_NAME[o])}</option>)}
                </select>
              </FloatField>
              <button type="button" className="btn ghost sm" disabled={disabled} onClick={() => setGroups(groups.filter((_, i) => i !== gi))} aria-label={t("commerce.pfRemoveGroup", { name: g.name || t("commerce.pfGroupName") })}>
                <Icon name="trash" size="s" />
              </button>
            </div>
            <ul className={d.values}>
              {g.values.map((v, vi) => (
                <li key={vi} className={d.value} data-value={vi}>
                  <label className={d.vLabel}>
                    {t("commerce.pfValueLabel")}
                    <input dir="auto" value={v.label} maxLength={40} disabled={disabled} onChange={(e) => setValue(gi, vi, { label: e.target.value })} />
                  </label>
                  {g.type === "colour" && (
                    <label className={d.vColour}>
                      {t("commerce.pfValueColour")}
                      <span className={d.colourRow}>
                        <input type="color" value={normaliseHex(v.hex) ?? "#222222"} disabled={disabled} onChange={(e) => setValue(gi, vi, { hex: e.target.value })} aria-label={t("commerce.pfValueColour")} />
                        <input className="ltr" value={v.hex ?? ""} maxLength={7} disabled={disabled} aria-invalid={!normaliseHex(v.hex)} onChange={(e) => setValue(gi, vi, { hex: e.target.value })} />
                      </span>
                    </label>
                  )}
                  <label className={d.vNum}>
                    {t("commerce.pfValueDelta")}
                    <DeltaInput value={v.price_delta} disabled={disabled} onCommit={(x) => setValue(gi, vi, { price_delta: x })} />
                  </label>
                  <label className={d.vNum}>
                    {t("commerce.pfValueStock")}
                    <StockInput value={v.stock} disabled={disabled} placeholder={t("commerce.stockUnlimited")} onCommit={(x) => setValue(gi, vi, { stock: x })} />
                  </label>
                  {images.length > 0 && (
                    <label className={d.vImage}>
                      {t("commerce.pfValueImage")}
                      <select value={v.image_id ?? ""} disabled={disabled} onChange={(e) => setValue(gi, vi, { image_id: e.target.value || null })}>
                        <option value="">{t("commerce.pfValueImageNone")}</option>
                        {images.map((img, i) => <option key={img.id} value={img.id}>{t("commerce.pfPicture", { n: number(i + 1) })}</option>)}
                      </select>
                    </label>
                  )}
                  <button type="button" className="btn ghost sm" disabled={disabled || g.values.length <= 1} onClick={() => setGroup(gi, { values: g.values.filter((_, j) => j !== vi) })} aria-label={t("commerce.pfRemoveValue", { label: v.label || t("commerce.pfValueLabel") })}>
                    <Icon name="trash" size="s" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="row">
              <button type="button" className="btn ghost sm" disabled={disabled || g.values.length >= MAX_VALUES} onClick={() => setGroup(gi, { values: [...g.values, newValue(g.type)] })}>
                <Icon name="plus" size="s" />{t("commerce.pfAddValue")}
              </button>
              {g.values.length >= MAX_VALUES && <span className="hint">{t("commerce.pfValuesFull", { max: number(MAX_VALUES) })}</span>}
            </div>
          </div>
        ))}
        {issueKeys.length > 0 && (
          <div role="alert" className={d.issues}>
            <b>{t("commerce.pfNotSaved")}</b>
            <ul>{issueKeys.map((k) => <li key={k}>{issueText(issues.find((i) => i.kind === k)!)}</li>)}</ul>
          </div>
        )}
        <div className="row">
          <button type="button" className="btn ghost sm" disabled={disabled || groups.length >= MAX_GROUPS} onClick={() => setGroups([...groups, newGroup("colour")])}>
            <Icon name="plus" size="s" />{t("commerce.pfAddGroup")}
          </button>
          {groups.length >= MAX_GROUPS && <span className="hint">{t("commerce.pfGroupsFull", { max: number(MAX_GROUPS) })}</span>}
        </div>
      </div>

      {/* ---- order limits and code */}
      <div className="two">
        <FloatField label={t("commerce.pfMin")}>
          <input className="ltr" inputMode="numeric" value={minText} disabled={disabled} aria-invalid={minParsed === undefined || rangeBad} onChange={(e) => {
            setMinText(e.target.value);
            const v = cleanQtyField(e.target.value);
            if (v !== undefined && !qtyRangeBad(v, maxParsed ?? null)) edit({ min_qty: v });
          }} />
        </FloatField>
        <FloatField label={t("commerce.pfMax")}>
          <input className="ltr" inputMode="numeric" value={maxText} disabled={disabled} aria-invalid={maxParsed === undefined || rangeBad} onChange={(e) => {
            setMaxText(e.target.value);
            const v = cleanQtyField(e.target.value);
            if (v !== undefined && !qtyRangeBad(minParsed ?? null, v)) edit({ max_qty: v });
          }} />
        </FloatField>
      </div>
      <span className="hint">{t("commerce.pfQtyHint")}</span>
      {(minParsed === undefined || maxParsed === undefined) && <span className="hint" role="alert">{t("commerce.pfQtyBad")}</span>}
      {rangeBad && <span className="hint" role="alert">{t("commerce.pfQtyRange")}</span>}
      </>)}
      <CountedField label={t("commerce.pfSku")} value={draft.sku ?? ""} max={40} dir="ltr" disabled={disabled} onChange={(v) => edit({ sku: v })} />

      {/* ---- preview */}
      <div className={d.block}>
        <div className={d.head}>
          <b>{t("commerce.pfPreview")}</b>
          <button type="button" className="btn ghost sm" aria-expanded={preview} onClick={() => setPreview(!preview)}>
            <Icon name="eye" size="s" />{preview ? t("commerce.pfHidePreview") : t("commerce.pfShowPreview")}
          </button>
        </div>
        {preview && (
          <>
            <span className="hint">{t("commerce.pfPreviewNote")}</span>
            <div className={d.preview} data-product-preview>
              <ProductDialog key={previewKey} inline product={toDetail(draft)} onClose={() => undefined} onAdd={() => undefined} onBuyNow={() => undefined} />
            </div>
          </>
        )}
      </div>
    </fieldset>
  );
}

/** An extra price field: keeps what is typed and sends it once it is a valid amount. */
function DeltaInput({ value, disabled, onCommit }: { value: string | number | null | undefined; disabled: boolean; onCommit: (v: string) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState(value === null || value === undefined || Number(value) === 0 ? "" : String(value));
  const bad = cleanDelta(text) === null;
  return (
    <>
      <input className="ltr" inputMode="decimal" value={text} placeholder="0.00" disabled={disabled} aria-invalid={bad} onChange={(e) => {
        setText(e.target.value);
        const ok = cleanDelta(e.target.value);
        if (ok !== null) onCommit(ok);
      }} />
      {bad && <span className="hint" role="alert">{t("commerce.pfBadDelta")}</span>}
    </>
  );
}

function StockInput({ value, disabled, placeholder, onCommit }: { value: number | null | undefined; disabled: boolean; placeholder: string; onCommit: (v: number | null) => void }) {
  const [text, setText] = useState(value === null || value === undefined ? "" : String(value));
  return (
    <input className="ltr" inputMode="numeric" value={text} placeholder={placeholder} disabled={disabled} aria-invalid={cleanOptionStock(text) === undefined} onChange={(e) => {
      setText(e.target.value);
      const v = cleanOptionStock(e.target.value);
      if (v !== undefined) onCommit(v);
    }} />
  );
}
