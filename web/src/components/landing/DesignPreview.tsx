"use client";

// The preview of one card design in the app's popup. "Use this design" goes to the real sign-up page.
import Link from "next/link";
import { Dialog } from "@/components/ui/Dialog";
import { useI18n } from "@/lib/i18n/client";
import { designFull, type LandingDesign } from "@/lib/landing/designs";
import s from "./landing.module.css";

export default function DesignPreview({ design, group, onClose }: { design: LandingDesign; group: string; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog
      wide
      title={design.name}
      description={t("home.gal.sub", { role: design.role, style: design.style })}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>{t("home.gal.keep")}</button>
          <Link className="btn accent" href="/register" data-autofocus>{t("home.gal.use")}</Link>
        </>
      }
    >
      <div className={s.preview}>
        <div className={s.previewPhone}>
          <div className={s.previewScreen} tabIndex={0} role="region" aria-label={t("home.gal.previewAlt", { style: design.style })}>
            <img src={designFull(design.top)} alt="" width={design.fw} height={design.fh} decoding="async" />
          </div>
        </div>
        <div className={s.previewSide}>
          <span className={s.previewCat}>{group}</span>
          <p className={s.tip}>{t("home.gal.tip")}</p>
        </div>
      </div>
    </Dialog>
  );
}
