import type { Metadata } from "next";
import Link from "next/link";
import { DemoStudio } from "@/components/demo/DemoStudio";
import s from "@/components/demo/Demo.module.css";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { AnimatedLogo } from "@/components/brand/AnimatedLogo";
import { PublicFooter } from "@/components/brand/PublicFooter";
import { APP_NAME } from "@/lib/config";
import { dirOf } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";

// The public "Try a demo card" page: no account, nothing stored here. The page holds no personal data, so it may be indexed;
// the request form posts to /demo/send, which is never indexed.
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("demo.metaTitle"), description: t("demo.metaDesc"), robots: { index: true, follow: true } };
}

export default async function DemoPage() {
  const { t, locale } = await getI18n();
  return (
    <div className={s.root} lang={locale} dir={dirOf(locale)}>
      <header className={s.top}>
        <AnimatedLogo label={t("common.homeOf", { app: APP_NAME })} />
        <div className={s.topLinks}>
          <Link href="/login">{t("auth.signIn")}</Link>
          <LanguageSwitcher />
        </div>
      </header>
      <main>
        <DemoStudio />
      </main>
      <PublicFooter />
    </div>
  );
}
