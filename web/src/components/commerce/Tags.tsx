"use client";

// The dish tags of a menu item: a picker for the owner's product form and the small badges a guest sees on the menu.
import { MAX_TAGS, PRODUCT_TAGS, TAG_ICON, TAG_LABEL, tagsOf, toggleTag, type ProductTag } from "@/lib/commerce/venue";
import { useI18n } from "@/lib/i18n/client";
import s from "./tags.module.css";

function TagIcon({ tag }: { tag: ProductTag }) {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={TAG_ICON[tag]} />
    </svg>
  );
}

/** The badges under a menu item's name (icon and words, so they never rely on colour alone). */
export function TagBadges({ tags }: { tags: readonly string[] | null | undefined }) {
  const { t } = useI18n();
  const list = tagsOf({ tags });
  if (list.length === 0) return null;
  return (
    <ul className={s.badges} aria-label={t("commerce.tagsLabel")}>
      {list.map((tag) => (
        <li key={tag} className={s.badge} data-tag={tag}><TagIcon tag={tag} />{t(TAG_LABEL[tag])}</li>
      ))}
    </ul>
  );
}

/** Up to six tags to switch on or off, in the product form. */
export function TagPicker({ value, disabled, onChange }: { value: readonly string[] | null | undefined; disabled?: boolean; onChange: (tags: ProductTag[]) => void }) {
  const { t, number } = useI18n();
  const on = tagsOf({ tags: value });
  return (
    <div role="group" aria-label={t("commerce.tagsLabel")} data-tag-picker>
      <span className={s.head}>{t("commerce.tagsLabel")}<small>{t("commerce.tagsCount", { n: number(on.length), max: number(MAX_TAGS) })}</small></span>
      <div className={s.picker}>
        {PRODUCT_TAGS.map((tag) => {
          const pressed = on.includes(tag);
          return (
            <button key={tag} type="button" className={s.pick} aria-pressed={pressed} disabled={disabled || (!pressed && on.length >= MAX_TAGS)} onClick={() => onChange(toggleTag(on, tag))}>
              <TagIcon tag={tag} />{t(TAG_LABEL[tag])}
            </button>
          );
        })}
      </div>
      <span className="hint">{t("commerce.tagsHint")}</span>
    </div>
  );
}
