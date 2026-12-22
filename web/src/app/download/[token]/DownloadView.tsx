"use client";

// The page behind the link in the download e-mail: what the file is, how many downloads are left, and the button. A link that is wrong,
// expired, used up or taken back all get the same message, so nobody can learn which links exist.
import { useCallback, useEffect, useState } from "react";
import s from "@/components/commerce/delivery.module.css";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Logo } from "@/components/Logo";
import { downloadFileUrl, publicCommerce, type DownloadInfo } from "@/lib/api-commerce";
import { fileSize, looksLikeToken } from "@/lib/commerce/digital";
import { useI18n } from "@/lib/i18n/client";

export function DownloadView({ token }: { token: string }) {
  const { t, number, date } = useI18n();
  const [info, setInfo] = useState<DownloadInfo | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "gone">(looksLikeToken(token) ? "loading" : "gone");

  const load = useCallback(async () => {
    try {
      setInfo(await publicCommerce.downloadInfo(token));
      setState("ready");
    } catch {
      setInfo(null);
      setState("gone");
    }
  }, [token]);

  useEffect(() => {
    if (looksLikeToken(token)) void load();
  }, [token, load]);

  return (
    <div className={s.page}>
      <header className={s.top}>
        <Logo />
        <LanguageSwitcher />
      </header>
      <main className={s.main}>
        <div className={s.card}>
          <div className={s.head}>
            <h1>{t("commerce.dlTitle")}</h1>
            {info && <p className={s.sub}>{t("commerce.dlFrom", { name: info.shop })}</p>}
          </div>
          {state === "loading" && <div className="skeleton" style={{ blockSize: 80 }} />}
          {state === "gone" && <p className={s.error} role="alert" data-download-gone>{t("commerce.dlGone")}</p>}
          {state === "ready" && info && (
            <>
              <div className={s.file}>
                <b dir="auto">{info.file_name || info.title}</b>
                <small>{fileSize(info.file_size)} · {t("commerce.dgLeft", { n: number(info.downloads_left), date: date(info.expires_at) })}</small>
              </div>
              <a className="btn" href={downloadFileUrl(token)} onClick={() => window.setTimeout(() => void load(), 2500)} data-download-button>{t("commerce.dgDownload")}</a>
              <p className="hint">{t("commerce.dlHint")}</p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
