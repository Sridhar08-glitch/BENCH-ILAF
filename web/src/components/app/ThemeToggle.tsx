"use client";

import { Icon } from "@/components/Icon";
import { useI18n } from "@/lib/i18n/client";
import { tk, type MessageKey } from "@/lib/i18n";
import { THEMES, nextTheme, type ThemePref } from "@/lib/theme";

const LABEL: Record<ThemePref, MessageKey> = { system: tk("shell.themeSystem"), light: tk("shell.themeLight"), dark: tk("shell.themeDark") };
const ICON: Record<ThemePref, string> = { system: "monitor", light: "sun", dark: "moon" };

/**
 * The colour theme control. "icon" is one round button in the top bar that steps through system, light and dark
 * (its label names the current choice); "segmented" shows the three choices side by side (sidebar footer).
 */
export function ThemeToggle({ theme, onChange, variant = "icon" }: { theme: ThemePref; onChange: (next: ThemePref) => void; variant?: "icon" | "segmented" }) {
  const { t } = useI18n();
  if (variant === "segmented") {
    return (
      <div className="seg themeseg" role="group" aria-label={t("shell.themeLabel")}>
        {THEMES.map((v) => (
          <button key={v} type="button" aria-pressed={theme === v} aria-label={t(LABEL[v])} title={t(LABEL[v])} onClick={() => onChange(v)}>
            <Icon name={ICON[v]} size="s" />
          </button>
        ))}
      </div>
    );
  }
  const name = t(LABEL[theme]);
  return (
    <button type="button" className="iconbtn" aria-label={t("shell.themeSwitch", { name })} title={name} onClick={() => onChange(nextTheme(theme))}>
      <Icon name={ICON[theme]} />
    </button>
  );
}
