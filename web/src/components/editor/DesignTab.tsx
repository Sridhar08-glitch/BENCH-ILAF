"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Icon } from "@/components/Icon";
import { useWs } from "@/components/app/WorkspaceContext";
import { CardView } from "@/components/card/CardView";
import { normalizeDesign } from "@/lib/library";
import type { CardPageData } from "@/lib/library/types";
import { cardLocale, dirOf } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import { DesignWizard } from "./design/DesignWizard";
import { Scaled } from "./design/Preview";
import { PackThumb, nameIn, usePackData } from "./design/CompanyDesigns";
import type { EditorApi } from "./types";

/** The Design tab: the step-by-step picker, or only the company's message when the design is locked. */
export function DesignTab({ ed }: { ed: EditorApi }) {
  const { isManager } = useWs();
  const { t } = useI18n();

  // A locked design template: the template is shown, read only, with the lock and a plain note.
  if (ed.card.design_lock) return <LockedTemplate ed={ed} name={ed.card.design_lock.template_name} />;

  if (ed.locked) {
    return (
      <div className="pane">
        <div className="notice warn" role="status">
          <Icon name="lock" />
          <div className="grow">
            <b>{t("editor.designLocked")}</b>
            {isManager ? (
              <>{t("editor.designLockedManager")} <Link href="/app/brand" style={{ fontWeight: 700 }}>{t("editor.designLockedBrand")}</Link></>
            ) : (
              t("editor.designLockedMember")
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="pane">
      <DesignWizard ed={ed} />
    </div>
  );
}

/** What an employee sees when a locked template sets the look: the card as it looks, the template name and the lock. Nothing to pick. */
function LockedTemplate({ ed, name }: { ed: EditorApi; name: string }) {
  const { t, locale } = useI18n();
  const { card, draft, icons } = ed;
  const lang = cardLocale(draft.language ?? "auto", locale);
  const data = useMemo<CardPageData>(
    () => ({
      name: draft.name, title: draft.title, company: draft.company, address: draft.address, photoUrl: card.photo_url, coverUrl: card.cover_url ?? null,
      publicUrl: card.public_url, saveContact: draft.save_contact, items: draft.items.map((it, i) => ({ ...it, res: icons[i] })), brand: ed.brand ?? null,
      locale: lang, customFace: null, design: normalizeDesign(card.design),
    }),
    [draft.name, draft.title, draft.company, draft.address, draft.save_contact, draft.items, icons, card.photo_url, card.cover_url, card.public_url, card.design, ed.brand, lang],
  );
  // A company design the template (or the card) uses is shown as it is, read only.
  const pk = card.pack ?? null;
  const packData = usePackData(ed, lang, pk);
  return (
    <div className="pane">
      <div className="notice warn" role="status">
        <Icon name="lock" />
        <div className="grow">
          <b>{t("editor.tplLocked")}</b>
          {" "}{t("editor.tplLockedMore")}
          <div className="hint">{t("editor.tplLockedName", { name })}</div>
        </div>
      </div>
      {pk && packData ? (
        <div style={{ display: "grid", gap: 8, justifyItems: "start" }}>
          <span className="hint">{t("editor.packsLockedShows", { company: nameIn(locale, pk.name, pk.name_ar) })}</span>
          <PackThumb design={{ key: pk.key, name: pk.name, name_ar: pk.name_ar, description: "", description_ar: "", mechanic: "", url: pk.url }} pack={pk} data={packData} width={160} label={t("editor.tplLockedPreview")} />
        </div>
      ) : (
      <div role="img" aria-label={t("editor.tplLockedPreview")} style={{ pointerEvents: "none", justifySelf: "start" }}>
        <Scaled width={180} ratio={1.5} dir={dirOf(lang)}>
          <CardView data={data} mode="preview" playKey={0} />
        </Scaled>
      </div>
      )}
    </div>
  );
}
