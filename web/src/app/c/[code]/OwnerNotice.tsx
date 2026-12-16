import Link from "next/link";
import { BrandMark } from "@/components/Logo";
import { I18nBoundary } from "@/lib/i18n/Boundary";
import { dirOf, type Locale } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";
import type { OwnerBlock } from "@/lib/card-lookup";
import { OwnerActions } from "./OwnerActions";
import s from "./state.module.css";

const BLOCK_TEXT = {
  plan: "card.ownerBlockPlan",
  company: "card.ownerBlockCompany",
  admin: "card.ownerBlockAdmin",
  name: "card.ownerBlockName",
  other: "card.ownerBlockOther",
} as const;

/** Shown only to the person who may edit a card that is still a draft, when they open its link. */
export async function OwnerNotice({ id, name, block, locale }: { id: string; name: string; block: OwnerBlock; locale?: Locale }) {
  const { t, locale: use } = await getI18n(locale);
  return (
    <main className={s.root} lang={use} dir={dirOf(use)} data-owner-notice>
      <div className={s.box}>
        <BrandMark adaptive height={30} />
        <span className={s.dots} aria-hidden="true"><i /><i /><i /></span>
        <div className={s.thumb} aria-hidden="true">
          <span className={s.thumbTag}>{t("editor.statusDraft")}</span>
          <span className={s.thumbName} dir="auto">{name || t("editor.untitled")}</span>
        </div>
        <h1>{t("card.ownerTitle")}</h1>
        <p>{t("card.ownerBody")}</p>
        {block !== "none" && (
          <div className={s.note} role="status">
            {t(BLOCK_TEXT[block])}
            {block === "plan" && <> <Link href="/app/billing">{t("card.ownerBlockPlanLink")}</Link></>}
          </div>
        )}
        <I18nBoundary areas={["common", "err", "apiError", "card"]} locale={use}>
          <OwnerActions
            id={id}
            canPublish={block === "none"}
            labels={{ publish: t("card.ownerPublish"), publishing: t("card.ownerPublishing"), preview: t("card.ownerPreview"), edit: t("card.ownerEdit") }}
          />
        </I18nBoundary>
      </div>
    </main>
  );
}

