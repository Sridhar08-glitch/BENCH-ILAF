"use client";

// The "what do you sell" part of a product's form: the kind (physical, digital file, free download, membership) and what each one
// needs: a private file for the two download kinds, a number of days for a membership. The file is checked here for type and size
// before it is sent; the server checks its content again and keeps it private.
import { FloatField } from "@/components/ui/FloatField";
import { useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/app/ui";
import { commerceApi, type Product } from "@/lib/api-commerce";
import {
  DURATION_PRESETS, FILE_ACCEPT, FILE_PROBLEM_KEY, KIND_NAME, PRODUCT_KINDS, cleanDuration, fileProblem, fileSize, isFileKind, kindOf, type ProductKind,
} from "@/lib/commerce/digital";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";

export function ProductKindFields({ cardId, draft, disabled, onKind, edit, local, flush }: {
  cardId: string;
  draft: Product;
  disabled: boolean;
  onKind: (kind: ProductKind) => void;
  edit: (patch: Partial<Product>) => void;
  local: (patch: Partial<Product>) => void;
  /** Saves the changes still waiting, so the server knows the kind before it gets the file. */
  flush?: () => Promise<void>;
}) {
  const { t, number } = useI18n();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState(draft.duration_days ? String(draft.duration_days) : "30");
  const kind = kindOf(draft);
  const daysBad = kind === "membership" && cleanDuration(days) === null;

  async function pick(file: File | undefined) {
    if (!file) return;
    const problem = fileProblem(file);
    if (problem) {
      toast(t(FILE_PROBLEM_KEY[problem]));
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setBusy(true);
    try {
      await flush?.();
      const saved = await commerceApi.uploadProductFile(cardId, draft.id, file);
      local({ file: saved.file ?? null });
    } catch (e) {
      toast(apiErrorText(e, t, "commerce.saveFailed"));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function drop() {
    setBusy(true);
    try {
      await commerceApi.deleteProductFile(cardId, draft.id);
      local({ file: null });
    } catch (e) {
      toast(apiErrorText(e, t, "commerce.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-kind-fields>
      <FloatField label={t("commerce.dgKind")}>
        <select value={kind} disabled={disabled} onChange={(e) => onKind(e.target.value as ProductKind)}>
          {PRODUCT_KINDS.map((k) => <option key={k} value={k}>{t(KIND_NAME[k])}</option>)}
        </select>
      </FloatField>
      {isFileKind(kind) && (
        <div data-file-field>
          <span style={{ fontWeight: 700, fontSize: 12, color: "var(--mute)" }}>{t("commerce.dgFile")}</span>
          <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input ref={fileRef} type="file" accept={FILE_ACCEPT} hidden onChange={(e) => void pick(e.target.files?.[0])} />
            <button type="button" className="btn ghost sm" disabled={disabled || busy} onClick={() => fileRef.current?.click()}>
              <Icon name="upload" size="s" />{busy ? t("editor.uploading") : draft.file ? t("commerce.dgReplaceFile") : t("commerce.dgUploadFile")}
            </button>
            {draft.file && (
              <>
                <span dir="auto" data-file-name>{draft.file.name} · {fileSize(draft.file.size)}</span>
                <button type="button" className="btn ghost sm" disabled={disabled || busy} onClick={() => void drop()}><Icon name="trash" size="s" />{t("commerce.dgRemoveFile")}</button>
              </>
            )}
          </div>
          <span className="hint">{draft.file ? t("commerce.dgFileHint") : t("commerce.dgFileNeeded")}</span>
        </div>
      )}
      {kind === "membership" && (
        <div data-duration-field>
          <FloatField label={t("commerce.dgDuration")}>
            <input className="ltr" inputMode="numeric" value={days} disabled={disabled} aria-invalid={daysBad} onChange={(e) => {
              setDays(e.target.value);
              const n = cleanDuration(e.target.value);
              if (n !== null) edit({ duration_days: n });
            }} />
          </FloatField>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            {DURATION_PRESETS.map((n) => (
              <button key={n} type="button" className="btn ghost sm" disabled={disabled} aria-pressed={cleanDuration(days) === n} onClick={() => { setDays(String(n)); edit({ duration_days: n }); }}>
                {t("commerce.dgDays", { n: number(n) })}
              </button>
            ))}
          </div>
          {daysBad ? <span className="hint" role="alert">{t("commerce.dgDurationBad")}</span> : <span className="hint">{t("commerce.dgDurationHint")}</span>}
        </div>
      )}
      {kind === "free_download" && <span className="hint">{t("commerce.dgFreeHint")}</span>}
    </div>
  );
}
