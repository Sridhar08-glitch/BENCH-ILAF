"use client";

// The members area. The access link from the e-mail carries a token in its address; it is moved into sessionStorage on the first
// visit and removed from the address bar, so it is not copied by accident or sent on in a referrer. The posts are fetched with the
// token in a request body. A wrong, revoked or unknown token shows one message; an expired membership shows when it ended and how to renew.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import s from "@/components/commerce/delivery.module.css";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Logo } from "@/components/Logo";
import { ApiError } from "@/lib/api";
import { publicCommerce, type MemberArea } from "@/lib/api-commerce";
import { fileSize, linkify, looksLikeToken, memberKey } from "@/lib/commerce/digital";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";

/** Read the token from the address once, keep it for this tab and clean the address. Falls back to what the tab already holds. */
function takeToken(code: string): string | null {
  let fromUrl: string | null = null;
  try {
    const url = new URL(window.location.href);
    fromUrl = url.searchParams.get("access");
    if (url.searchParams.has("access")) {
      url.searchParams.delete("access");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
  } catch {
    /* an odd address: nothing to take */
  }
  try {
    if (looksLikeToken(fromUrl)) {
      window.sessionStorage.setItem(memberKey(code), fromUrl);
      return fromUrl;
    }
    const saved = window.sessionStorage.getItem(memberKey(code));
    return looksLikeToken(saved) ? saved : null;
  } catch {
    return looksLikeToken(fromUrl) ? fromUrl : null;
  }
}

export function MembersView({ code }: { code: string }) {
  const { t, date, number } = useI18n();
  const [token, setToken] = useState<string | null>(null);
  const [area, setArea] = useState<MemberArea | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "none" | "error">("loading");
  const [error, setError] = useState("");

  const open = useCallback(
    async (tok: string) => {
      try {
        setArea(await publicCommerce.memberArea(code, tok));
        setState("ok");
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) {
          setState("none");
        } else {
          setError(apiErrorText(e, t, "commerce.sendFailed"));
          setState("error");
        }
      }
    },
    [code, t],
  );

  useEffect(() => {
    const tok = takeToken(code);
    setToken(tok);
    if (tok) void open(tok);
    else setState("none");
  }, [code, open]);

  async function getFile(postId: string, name: string) {
    if (!token) return;
    try {
      await publicCommerce.memberFile(code, postId, token, name);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 404 ? t("commerce.mpFileGone") : apiErrorText(e, t, "commerce.sendFailed"));
    }
  }

  return (
    <div className={s.page}>
      <header className={s.top}>
        <Logo />
        <LanguageSwitcher />
      </header>
      <main className={s.main}>
        <div className={s.card}>
          <div className={s.head}>
            <h1>{area ? t("commerce.mpTitle", { name: area.card_name }) : t("commerce.mpTitleShort")}</h1>
            {area?.name && <p className={s.sub} dir="auto">{area.name}</p>}
          </div>
          {state === "loading" && <div className="skeleton" style={{ blockSize: 120 }} />}
          {state === "none" && <p className={s.error} role="alert" data-members-none>{t("commerce.mpNone")}</p>}
          {state === "error" && <p className={s.error} role="alert">{error}</p>}
          {state === "ok" && area && area.state === "expired" && (
            <div data-members-expired>
              <p className={s.notice} role="status">{t("commerce.mpExpired", { date: date(area.ends_at) })}</p>
              <p>{t("commerce.mpRenew")}</p>
              <Link className="btn" href={`/c/${encodeURIComponent(area.card_code)}`}>{t("commerce.mpOpenCard")}</Link>
            </div>
          )}
          {state === "ok" && area && area.state === "active" && (
            <>
              <span className={s.days} data-days-left>{t("commerce.mpDaysLeft", { n: number(area.days_left), date: date(area.ends_at) })}</span>
              {error && <p className={s.error} role="alert">{error}</p>}
              {area.posts.length === 0 ? (
                <p className="hint" data-members-empty>{t("commerce.mpEmpty")}</p>
              ) : (
                <ul className={s.posts}>
                  {area.posts.map((p) => (
                    <li key={p.id} className={s.post} data-post={p.id}>
                      {p.pinned && <span className={s.pin}>{t("commerce.mbPinnedTag")}</span>}
                      <h2 dir="auto">{p.title}</h2>
                      <time dateTime={p.published_at}>{date(p.published_at)}</time>
                      {p.body && (
                        <p className={s.body} dir="auto">
                          {linkify(p.body).map((part, i) => (part.href ? <a key={i} href={part.href} target="_blank" rel="noopener noreferrer nofollow">{part.text}</a> : <span key={i}>{part.text}</span>))}
                        </p>
                      )}
                      {p.file && (
                        <button type="button" className="btn ghost sm" style={{ alignSelf: "flex-start" }} onClick={() => void getFile(p.id, p.file!.name)} data-post-file>
                          {t("commerce.mpFile", { name: p.file.name, size: fileSize(p.file.size) })}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
