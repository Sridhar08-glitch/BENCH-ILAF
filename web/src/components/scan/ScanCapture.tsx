"use client";

// A "Scan a card or badge" button: take or choose a photo, read it in the browser (the photo never leaves the phone) and hand the
// parsed fields to the form. Uses the same engine files as the scan page (/ocr).
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/lib/i18n/client";
import { IMAGE_ACCEPT, isAllowedImage } from "@/lib/images";
import { loadTesseractEngine, prepareImage, type OcrEngine, type OcrProgress } from "@/lib/scan/ocr";
import { parseCardText, type ParsedCard } from "@/lib/scan/parse";

export function ScanCapture({ onParsed }: { onParsed: (p: ParsedCard) => void }) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const engine = useRef<OcrEngine | null>(null);
  const [progress, setProgress] = useState<OcrProgress | null>(null);
  const [error, setError] = useState("");

  useEffect(() => () => {
    void engine.current?.dispose();
    engine.current = null;
  }, []);

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (!isAllowedImage(file)) return setError(t("common.useImage"));
    setError("");
    setProgress({ stage: "loading", progress: 0 });
    try {
      if (!engine.current) engine.current = await loadTesseractEngine((p) => setProgress(p));
      if (!engine.current) return setError(t("tools.scanReaderFailed"));
      const result = await engine.current.recognize(await prepareImage(file), (p) => setProgress(p));
      if (!result.text.trim()) return setError(t("tools.scanNoText"));
      onParsed(parseCardText(result.text));
    } catch {
      setError(t("tools.scanReadFailed"));
    } finally {
      setProgress(null);
      if (input.current) input.current.value = "";
    }
  }

  const percent = Math.round((progress?.progress ?? 0) * 100);
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <input ref={input} type="file" accept={IMAGE_ACCEPT} capture="environment" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
      <button type="button" className="btn ghost" disabled={!!progress} onClick={() => input.current?.click()}><Icon name="scan" size="s" />{t("tools.scanForEvent")}</button>
      {progress && (
        <div role="status" aria-live="polite">
          <div className="hint">{progress.stage === "reading" ? t("tools.scanReading", { percent }) : t("tools.scanLoadingReader", { percent })}</div>
          <div style={{ height: 6, background: "var(--surface-2)", borderRadius: 3, overflow: "hidden", marginBlockStart: 6 }}>
            <div style={{ width: `${percent}%`, height: "100%", background: "var(--orange)", transition: "width .2s" }} />
          </div>
        </div>
      )}
      {error && <span className="err" role="alert">{error}</span>}
    </div>
  );
}
