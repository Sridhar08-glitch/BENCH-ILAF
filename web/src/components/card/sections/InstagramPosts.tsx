import { embedUrl, postsToShow } from "@/lib/commerce/instagram";
import { isSafeHref } from "@/lib/card/href";
import { SectionHead } from "./Head";
import type { SectionContext } from "./types";
import s from "./sections.module.css";

/** The card's Instagram posts, drawn on the server as Instagram's own public embeds (no Instagram login or keys). Each post has a
 *  plain link under it, so it still works when the embed is blocked. Nothing is drawn when there are no posts. */
export function InstagramPosts({ posts, ctx, followHref }: { posts: string[]; ctx: SectionContext; followHref: string | null }) {
  const list = postsToShow(posts);
  if (list.length === 0) return null;
  const { t } = ctx;
  const follow = isSafeHref(followHref) ? followHref : null;
  return (
    <div className={s.list} data-instagram-posts>
      <section className={s.sec} data-section="instagram-posts">
        <SectionHead title={t("commerce.igFrom")} />
        <ul className={s.igList}>
          {list.map((post, i) => (
            <li key={post} className={`${s.panel} ${s.igItem}`}>
              <iframe
                className={s.igFrame}
                src={embedUrl(post) ?? undefined}
                title={t("commerce.igFrame", { n: String(i + 1), total: String(list.length) })}
                loading="lazy"
                sandbox="allow-scripts allow-same-origin allow-popups"
                referrerPolicy="no-referrer"
              />
              <a className={s.igLink} href={post} target="_blank" rel="noopener noreferrer">{t("commerce.igView")}</a>
            </li>
          ))}
        </ul>
        {follow && (
          <a className={`${s.btn} ${s.soft} ${s.block}`} href={follow} target="_blank" rel="noopener noreferrer">{t("commerce.igFollow")}</a>
        )}
      </section>
    </div>
  );
}
