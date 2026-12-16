"use client";

// On the sign-up page: when the visitor came from the demo page, a short line says which look they chose. (The name is put into the
// form by RegisterForm.) Nothing is read when the demo page left nothing in this browser.
import { useEffect, useState } from "react";
import { loadCarry } from "@/lib/demo/demo";
import { useI18n } from "@/lib/i18n/client";

export function DemoCarryNote() {
  const { t } = useI18n();
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    const fromAddress = Number(new URLSearchParams(window.location.search).get("demo"));
    const c = loadCarry();
    setTop(c?.top ?? (Number.isInteger(fromAddress) && fromAddress >= 338 && fromAddress <= 447 ? fromAddress : null));
  }, []);
  if (!top) return null;
  return <p className="notice" role="status">{t("demo.carryNote", { top })}</p>;
}
