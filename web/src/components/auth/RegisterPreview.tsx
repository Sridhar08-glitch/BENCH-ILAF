"use client";

// The live card next to the sign-up form: it fills in the name as the person types it. A drawn phone with a drawn card:
// no real person, no photo, nothing is saved or sent from here.
import { BrandDots } from "@/components/app/BrandDots";
import { useDraftName } from "@/lib/auth/registerDraft";
import { useI18n } from "@/lib/i18n/client";
import styles from "./RegisterPreview.module.css";

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => Array.from(w)[0]).join("").toUpperCase();

export function RegisterPreview() {
  const { t } = useI18n();
  const name = useDraftName().trim();
  const ini = initials(name);
  return (
    <div className={styles.wrap}>
      <div className={styles.label}><BrandDots /> {t("auth.previewLabel")}</div>
      <div className={styles.glow} aria-hidden="true" />
      <div className={styles.phone} role="img" aria-label={t("auth.previewLabel")}>
        <div className={styles.screen}>
          <div className={styles.cover} />
          <div className={styles.photo} data-has={!!ini}>
            {ini ? <span key={ini}>{ini}</span> : <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="9" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7z" /></svg>}
          </div>
          <b className={styles.name} data-empty={!name} dir="auto">{name || t("auth.previewName")}</b>
          <span className={styles.job}>{t("auth.previewTitle")}</span>
          <i className={styles.save}>{t("auth.previewSave")}</i>
          <i className={styles.row}>{t("auth.previewWhatsapp")}</i>
          <i className={styles.row}>{t("auth.previewEmail")}</i>
          <i className={styles.row}>{t("auth.previewWebsite")}</i>
          <span className={styles.by}><BrandDots /></span>
        </div>
      </div>
    </div>
  );
}
