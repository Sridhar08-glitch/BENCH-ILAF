"use client";

// "Where we met": a place typed by the person, and a position that is only taken when they tap "Use my location".
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/lib/i18n/client";
import { currentFix, formatPosition } from "@/lib/scan/places";

export interface MetValue {
  place: string;
  pos: { lat: number; lng: number } | null;
}

export const NO_MET: MetValue = { place: "", pos: null };

export function MetPlace({ value, onChange }: { value: MetValue; onChange: (v: MetValue) => void }) {
  const { t } = useI18n();
  const [state, setState] = useState<"idle" | "busy" | "denied" | "unsupported" | "failed">("idle");

  async function locate() {
    setState("busy");
    const fix = await currentFix(typeof navigator !== "undefined" ? navigator.geolocation : null);
    if (fix.ok) {
      setState("idle");
      onChange({ ...value, pos: { lat: fix.lat, lng: fix.lng } });
    } else {
      setState(fix.reason === "denied" ? "denied" : fix.reason === "unsupported" ? "unsupported" : "failed");
    }
  }

  const problem = state === "denied" ? t("tools.metDenied") : state === "unsupported" ? t("tools.metUnsupported") : state === "failed" ? t("tools.metFailed") : "";
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <label>
        {t("tools.metPlace")}
        <input value={value.place} maxLength={120} dir="auto" autoComplete="off" onChange={(e) => onChange({ ...value, place: e.target.value })} />
        <span className="hint">{t("tools.metPlaceHint")}</span>
      </label>
      <div className="row" style={{ alignItems: "center" }}>
        {value.pos ? (
          <>
            <span className="pill ok" role="status"><bdi>{t("tools.metLocated", { pos: formatPosition(value.pos.lat, value.pos.lng) })}</bdi></span>
            <button type="button" className="btn ghost sm" onClick={() => onChange({ ...value, pos: null })}>{t("tools.metRemovePos")}</button>
          </>
        ) : (
          <button type="button" className="btn ghost sm" disabled={state === "busy"} onClick={() => void locate()}>
            <Icon name="pin" size="s" />{state === "busy" ? t("tools.metLocating") : t("tools.metLocate")}
          </button>
        )}
      </div>
      <span className="hint">{t("tools.metPosHint")}</span>
      {problem && <span className="err" role="alert">{problem}</span>}
    </div>
  );
}
