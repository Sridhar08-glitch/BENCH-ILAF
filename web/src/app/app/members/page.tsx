"use client";

// Members: the people who bought a membership of a card, and the members-only posts only they can read. The owner writes plain-text
// posts (links in them become links; nothing else is ever markup), attaches one private file to a post, and can revoke, extend or
// re-send the access of a member. Everything is per card; a personal account has one card, a company picks one of its own.
import { FloatField } from "@/components/ui/FloatField";
import Link from "next/link";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { ErrorBox, PageHead, SkeletonBlocks, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { StoreTabs } from "@/components/commerce/StoreTabs";
import { Switch } from "@/components/app/Switch";
import { EmptyState } from "@/components/guide/EmptyState";
import s from "@/components/leads/leads.module.css";
import { commerceApi, commerceKeys, type Member, type MemberPost } from "@/lib/api-commerce";
import { commerceCards } from "@/lib/card-order";
import { FILE_ACCEPT, FILE_PROBLEM_KEY, MEMBER_STATUS_NAME, fileProblem, fileSize } from "@/lib/commerce/digital";
import { useCards } from "@/lib/hooks";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";

const MAX_BODY = 5000;
const MAX_TITLE = 120;

export default function MembersPage() {
  const { current, isManager, user } = useWs();
  const { t } = useI18n();
  const cards = useCards(current.id);
  const mine = commerceCards(cards.data ?? [], user.id, isManager);
  const [picked, setPicked] = useState<string | null>(null);
  const card = mine.find((x) => x.id === picked) ?? mine[0] ?? null;
  return (
    <div className="view">
      <PageHead title={t("commerce.mbTitle")} sub={t("commerce.mbSub")} />
      <StoreTabs />
      {cards.isLoading ? (
        <SkeletonBlocks rows={3} />
      ) : cards.error ? (
        <ErrorBox error={cards.error} onRetry={() => void cards.refetch()} />
      ) : !card ? (
        <EmptyState title={t("commerce.productsEmptyTitle")} action={<Link className="btn" href="/app/cards">{t("commerce.productsMakeCard")}</Link>}>{t("commerce.productsNoCard")}</EmptyState>
      ) : (
        <>
          {mine.length > 1 && (
            <label style={{ display: "block", maxInlineSize: 360, marginBlockEnd: 16 }}>
              {t("commerce.productsPickCard")}
              <select value={card.id} onChange={(e) => setPicked(e.target.value)}>
                {mine.map((x) => <option key={x.id} value={x.id}>{x.is_company ? t("cards.companyCardPill") : x.label || x.name}</option>)}
              </select>
            </label>
          )}
          <CardMembers key={card.id} cardId={card.id} />
        </>
      )}
    </div>
  );
}

function CardMembers({ cardId }: { cardId: string }) {
  return (
    <div style={{ display: "grid", gap: 28 }}>
      <Posts cardId={cardId} />
      <MemberList cardId={cardId} />
    </div>
  );
}

// ---------------------------------------------------------------- the posts
function Posts({ cardId }: { cardId: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: commerceKeys.memberPosts(cardId), queryFn: () => commerceApi.memberPosts(cardId) });
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [pinned, setPinned] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: commerceKeys.memberPosts(cardId) });
  const create = useMutation({
    mutationFn: () => commerceApi.createMemberPost(cardId, { title: title.trim(), body: body.trim(), pinned }),
    onSuccess: () => {
      setTitle("");
      setBody("");
      setPinned(false);
      setAdding(false);
      void refresh();
    },
    onError: (e) => toast(apiErrorText(e, t, "commerce.saveFailed")),
  });
  const rows = q.data ?? [];
  return (
    <section aria-labelledby="mb-posts">
      <div className={s.viewRow}>
        <h2 id="mb-posts" style={{ margin: 0, fontSize: 18 }}>{t("commerce.mbPosts")}</h2>
        {!adding && <button type="button" className="btn sm" onClick={() => setAdding(true)}><Icon name="plus" size="s" />{t("commerce.mbAddPost")}</button>}
      </div>
      <p className="hint">{t("commerce.mbPostsHint")}</p>
      {adding && (
        <form className={s.rowCard} style={{ display: "grid", gap: 10 }} onSubmit={(e) => { e.preventDefault(); if (title.trim()) create.mutate(); }}>
          <FloatField label={t("commerce.mbPostTitle")}>
            <input dir="auto" value={title} maxLength={MAX_TITLE} onChange={(e) => setTitle(e.target.value)} required />
          </FloatField>
          <label>
            {t("commerce.mbPostBody")}
            <textarea dir="auto" rows={5} value={body} maxLength={MAX_BODY} onChange={(e) => setBody(e.target.value)} />
            <span className="hint">{t("commerce.mbBodyCount", { n: String(body.length), max: String(MAX_BODY) })}</span>
          </label>
          <label className="chkrow">
            <input type="checkbox" className="chk" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
            {t("commerce.mbPinned")}
          </label>
          <div className="row" style={{ gap: 8 }}>
            <button type="submit" className="btn sm" disabled={create.isPending || !title.trim()}>{t("commerce.mbPublish")}</button>
            <button type="button" className="btn ghost sm" onClick={() => setAdding(false)}>{t("common.cancel")}</button>
          </div>
        </form>
      )}
      {q.isLoading ? <SkeletonBlocks rows={2} /> : q.error ? <ErrorBox error={q.error} onRetry={() => void q.refetch()} /> : rows.length === 0 && !adding ? (
        <p className="hint" data-no-posts>{t("commerce.mbNoPosts")}</p>
      ) : (
        <div className={s.rowStack} style={{ marginBlockStart: 12 }}>
          {rows.map((p) => <PostRow key={p.id} cardId={cardId} post={p} onChanged={() => void refresh()} />)}
        </div>
      )}
    </section>
  );
}

function PostRow({ cardId, post, onChanged }: { cardId: string; post: MemberPost; onChanged: () => void }) {
  const { t, date } = useI18n();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(post.title);
  const [body, setBody] = useState(post.body);
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
      onChanged();
    } catch (e) {
      toast(apiErrorText(e, t, "commerce.saveFailed"));
    } finally {
      setBusy(false);
    }
  }
  async function upload(file: File | undefined) {
    if (!file) return;
    const problem = fileProblem(file);
    if (problem) return toast(t(FILE_PROBLEM_KEY[problem]));
    await run(() => commerceApi.uploadMemberPostFile(cardId, post.id, file));
    if (fileRef.current) fileRef.current.value = "";
  }
  return (
    <div className={s.rowCard} style={{ display: "grid", gap: 8 }} data-post={post.id}>
      <div className={s.viewRow}>
        <button type="button" className="btn ghost sm" aria-expanded={open} onClick={() => setOpen(!open)} style={{ textAlign: "start" }}>
          <b dir="auto">{post.title}</b>{post.pinned && <small className="hint"> · {t("commerce.mbPinnedTag")}</small>}
          <small className="hint"> · {date(post.published_at)}{post.file ? ` · ${post.file.name}` : ""}</small>
        </button>
        <span className="row" style={{ gap: 8 }}>
          <Switch checked={post.pinned} disabled={busy} label={t("commerce.mbPinned")} onChange={(pinned) => void run(() => commerceApi.updateMemberPost(cardId, post.id, { pinned }))} />
          <button type="button" className="btn ghost sm" disabled={busy} onClick={() => { if (window.confirm(t("commerce.mbDeletePost", { title: post.title }))) void run(() => commerceApi.deleteMemberPost(cardId, post.id)); }}>
            <Icon name="trash" size="s" />{t("commerce.mbDelete")}
          </button>
        </span>
      </div>
      {open && (
        <div style={{ display: "grid", gap: 10 }}>
          <FloatField label={t("commerce.mbPostTitle")}>
            <input dir="auto" value={title} maxLength={MAX_TITLE} onChange={(e) => setTitle(e.target.value)} />
          </FloatField>
          <FloatField label={t("commerce.mbPostBody")}>
            <textarea dir="auto" rows={5} value={body} maxLength={MAX_BODY} onChange={(e) => setBody(e.target.value)} />
          </FloatField>
          <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button type="button" className="btn sm" disabled={busy || !title.trim()} onClick={() => void run(() => commerceApi.updateMemberPost(cardId, post.id, { title: title.trim(), body: body.trim() }))}>{t("common.save")}</button>
            <input ref={fileRef} type="file" accept={FILE_ACCEPT} hidden onChange={(e) => void upload(e.target.files?.[0])} />
            <button type="button" className="btn ghost sm" disabled={busy} onClick={() => fileRef.current?.click()}><Icon name="upload" size="s" />{post.file ? t("commerce.dgReplaceFile") : t("commerce.mbAttach")}</button>
            {post.file && (
              <>
                <span dir="auto">{post.file.name} · {fileSize(post.file.size)}</span>
                <button type="button" className="btn ghost sm" disabled={busy} onClick={() => void run(() => commerceApi.deleteMemberPostFile(cardId, post.id))}><Icon name="trash" size="s" />{t("commerce.dgRemoveFile")}</button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the members
function MemberList({ cardId }: { cardId: string }) {
  const { t, date } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: commerceKeys.members(cardId), queryFn: () => commerceApi.members(cardId) });
  const act = useMutation({
    mutationFn: (v: { id: string; action: "revoke" | "extend" | "resend" }) => commerceApi.memberAction(cardId, v.id, v.action),
    onSuccess: (_row, v) => {
      toast(t(v.action === "resend" ? "commerce.mbResent" : v.action === "extend" ? "commerce.mbExtended" : "commerce.mbRevoked"));
      void qc.invalidateQueries({ queryKey: commerceKeys.members(cardId) });
    },
    onError: (e) => toast(apiErrorText(e, t, "commerce.saveFailed")),
  });
  const rows: Member[] = q.data ?? [];
  return (
    <section aria-labelledby="mb-members">
      <div className={s.viewRow}>
        <h2 id="mb-members" style={{ margin: 0, fontSize: 18 }}>{t("commerce.mbMembers")}</h2>
        {rows.length > 0 && <button type="button" className="btn ghost sm" onClick={() => void commerceApi.downloadMembersCsv(cardId).catch((e) => toast(apiErrorText(e, t, "commerce.saveFailed")))}><Icon name="download" size="s" />{t("commerce.mbCsv")}</button>}
      </div>
      {q.isLoading ? <SkeletonBlocks rows={2} /> : q.error ? <ErrorBox error={q.error} onRetry={() => void q.refetch()} /> : rows.length === 0 ? (
        <p className="hint" data-no-members>{t("commerce.mbNoMembers")}</p>
      ) : (
        <div className={s.rowStack} style={{ marginBlockStart: 12 }}>
          {rows.map((m) => (
            <div key={m.id} className={s.rowCard} style={{ display: "grid", gap: 8 }} data-member={m.status}>
              <div className={s.viewRow}>
                <span>
                  <b dir="auto">{m.name || m.email}</b>
                  <span className="hint"> · {t(MEMBER_STATUS_NAME[m.status])}</span>
                </span>
                <span className="hint">{t("commerce.mbEnds", { date: date(m.ends_at) })}</span>
              </div>
              <div className="hint" style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                {m.phone && <span className="ltr">{m.phone}</span>}
                {m.email && <span className="ltr">{m.email}</span>}
              </div>
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="btn ghost sm" disabled={act.isPending} onClick={() => act.mutate({ id: m.id, action: "extend" })}>{t("commerce.mbExtend")}</button>
                <button type="button" className="btn ghost sm" disabled={act.isPending || m.status === "revoked" || !m.email} onClick={() => act.mutate({ id: m.id, action: "resend" })}>{t("commerce.mbResend")}</button>
                <button type="button" className="btn ghost sm" disabled={act.isPending || m.status === "revoked"} onClick={() => { if (window.confirm(t("commerce.mbRevokeConfirm", { name: m.name || m.email }))) act.mutate({ id: m.id, action: "revoke" }); }}>{t("commerce.mbRevoke")}</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
