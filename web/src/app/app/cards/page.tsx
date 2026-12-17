"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { TeamPrompt } from "@/components/app/TeamPrompt";
import { ErrorBox, PageHead, SkeletonBlocks, UpgradeNotice, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { EmptyState } from "@/components/guide/EmptyState";
import { GettingStarted } from "@/components/guide/GettingStarted";
import { TourButton } from "@/components/guide/TourButton";
import { announce } from "@/lib/guide/api";
import { BulkActionDialog } from "@/components/ops/BulkActionDialog";
import { Check, ResultsDialog, SelectionBar } from "@/components/ops/shared";
import { api, isUpgradeError } from "@/lib/api";
import { CARD_ACTIONS, allSelected, pruneSelection, selectAll, toggleId, type CardBulkAction } from "@/lib/ops/bulk";
import { keys, useCards, usePlans, useWorkspaceDetail } from "@/lib/hooks";
import { VerifiedBadge } from "@/components/card/VerifiedBadge";
import { ManageExtras } from "@/components/extras/ManageExtras";
import { PayScreen } from "@/components/extras/PayScreen";
import { PlanBanner } from "@/components/extras/ExtraLock";
import { usePurchases } from "@/lib/extras/hooks";
import type { Purchase } from "@/lib/extras/api";
import { cardAllowance, moveId } from "@/lib/card-order";
import { cardOrderApi } from "@/lib/security-api";
import { useI18n } from "@/lib/i18n/client";
import type { BulkResult } from "@/lib/types";
import { CardTile } from "@/components/cards/CardTile";
import { NewCardChoice } from "@/components/cards/NewCardChoice";
import { NEW_COMPANY_EVENT } from "@/lib/guide/api";
import type { CardPurpose } from "@/lib/types";
import { CardsHero } from "@/components/cards/CardsHero";
import { filterCards, type StatusFilter } from "@/components/cards/logic";
import s from "@/components/cards/cards.module.css";

export default function CardsPage() {
  const { current, isManager, isCompany, user, workspaces, setCurrent } = useWs();
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const cards = useCards(current.id);
  const [err, setErr] = useState<unknown>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulk, setBulk] = useState<CardBulkAction | null>(null);
  const [bulkResult, setBulkResult] = useState<BulkResult | null>(null);
  const [bulkErr, setBulkErr] = useState<unknown>(null);
  // The pay screen (a new card, or a card that is not paid yet) and Manage extras of one card. Personal workspaces only.
  const [pay, setPay] = useState<{ id: string; name: string } | "new" | null>(null);
  // The question "who is this card for?", and the answer while the pay screen is open.
  const [asking, setAsking] = useState(false);
  const [purpose, setPurpose] = useState<CardPurpose>("individual");
  const [manage, setManage] = useState<{ id: string; name: string } | null>(null);

  const create = useMutation({
    mutationFn: (purpose: CardPurpose = "individual") => api.createCard(current.id, { name: user.full_name, purpose }),
    onSuccess: (c) => {
      // The answer carries what the API really saved: an employee under locked name or title rules gets the company's values, not the typed ones.
      qc.setQueryData(keys.card(c.id), c);
      void qc.invalidateQueries({ queryKey: keys.cards(current.id) });
      void qc.invalidateQueries({ queryKey: keys.workspaces });
      router.push(`/app/cards/${c.id}`);
    },
    onError: setErr,
  });
  // The company's own card, for its own shop, hours or bookings: owners and admins make it once.
  const companyCard = useMutation({
    mutationFn: () => api.companyCard(current.id),
    onSuccess: (c) => {
      qc.setQueryData(keys.card(c.id), c);
      void qc.invalidateQueries({ queryKey: keys.cards(current.id) });
      router.push(`/app/cards/${c.id}`);
    },
    onError: setErr,
  });
  const duplicate = useMutation({
    mutationFn: (id: string) => api.duplicateCard(id),
    onSuccess: () => {
      toast(t("cards.duplicated"));
      void qc.invalidateQueries({ queryKey: keys.cards(current.id) });
      void qc.invalidateQueries({ queryKey: keys.workspaces });
    },
    onError: setErr,
  });
  const setPublished = useMutation({
    mutationFn: (v: { id: string; publish: boolean }) => (v.publish ? api.publishCard(v.id) : api.unpublishCard(v.id)),
    onSuccess: (_c, v) => {
      toast(v.publish ? t("cards.published") : t("cards.unpublished"));
      if (v.publish) announce("card_published");
      setErr(null);
      void qc.invalidateQueries({ queryKey: keys.cards(current.id) });
    },
    onError: setErr,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteCard(id),
    onSuccess: () => {
      toast(t("cards.deleted"));
      void qc.invalidateQueries({ queryKey: keys.cards(current.id) });
      void qc.invalidateQueries({ queryKey: keys.workspaces });
    },
    onError: setErr,
  });

  const reorder = useMutation({
    mutationFn: (order: string[]) => cardOrderApi.reorder(current.id, order),
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.cards(current.id) }),
    onError: setErr,
  });
  const makeDefault = useMutation({
    mutationFn: (id: string) => cardOrderApi.makeDefault(id),
    onSuccess: () => {
      toast(t("cardx.defaultSet"));
      void qc.invalidateQueries({ queryKey: keys.cards(current.id) });
    },
    onError: setErr,
  });
  const plans = usePlans();
  const detail = useWorkspaceDetail(isCompany ? current.id : "");
  const verified = isCompany ? detail.data?.verified_domain ?? null : null;

  const runBulk = useMutation({
    mutationFn: (v: { action: CardBulkAction; ids: string[] }) => api.bulkCards(current.id, v),
    onSuccess: (r) => {
      setBulk(null);
      setBulkErr(null);
      setBulkResult(r);
      setSelected([]);
      void qc.invalidateQueries({ queryKey: keys.cards(current.id) });
      void qc.invalidateQueries({ queryKey: keys.workspaces });
      void qc.invalidateQueries({ queryKey: ["audit", current.id] });
    },
    onError: setBulkErr,
  });

  async function copyLink(url: string, draft = false) {
    try {
      await navigator.clipboard.writeText(url);
      toast(draft ? t("card.draftCopied") : t("cards.linkCopied"));
    } catch {
      toast(t("cards.copyFailed"));
    }
  }

  const list = useMemo(() => cards.data ?? [], [cards.data]);
  const ids = useMemo(() => list.map((c) => c.id), [list]);
  // Search, status filter and the grid or list layout (the layout is remembered on this device).
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState<StatusFilter>("all");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  useEffect(() => {
    try {
      if (window.localStorage.getItem("bench_cards_layout") === "list") setLayout("list");
    } catch {
      /* private mode: keep the grid */
    }
  }, []);
  const pickLayout = (l: "grid" | "list") => {
    setLayout(l);
    try {
      window.localStorage.setItem("bench_cards_layout", l);
    } catch {
      /* private mode */
    }
  };
  const shown = useMemo(() => {
    return filterCards(list, query, only);
  }, [list, query, only]);
  useEffect(() => {
    setSelected((sel) => {
      const next = pruneSelection(sel, ids);
      return next.length === sel.length ? sel : next;
    });
  }, [ids]);
  const bulkDef = CARD_ACTIONS.find((a) => a.id === bulk);
  const canCreate = isManager || list.length === 0;
  const hasCompanyCard = list.some((c) => c.is_company);
  // A person's own workspace: the plan says how many cards fit, and the cards can be put in order.
  const personal = !isCompany;
  const maxCards = personal ? plans.data?.find((p) => p.code === current.subscription.plan_code)?.max_cards : undefined;
  const allowance = cardAllowance(list.length, maxCards);
  const orderable = personal && list.length > 1;
  // Old Personal and Business plans keep every extra and their own card allowance; every other personal workspace buys cards one by one.
  const sub = current.subscription;
  const legacy = personal && sub.live && (sub.plan_code === "personal" || sub.plan_code === "business");
  const perCard = personal && !legacy;
  const purchases = usePurchases(current.id, perCard);
  const purchaseOf = (cardId: string): Purchase | undefined => purchases.data?.find((p) => p.card_id === cardId);
  // Adding a card: the first card is the free trial card, every other card is paid for on its own screen.
  const addCard = () => {
    setErr(null);
    // A personal space asks who the card is for first; a company space always makes a company card.
    if (personal) setAsking(true);
    else create.mutate("individual");
  };
  // "For a company": open one the person is already in (its own rules apply there), or start a new one.
  const companyChosen = (id: string | null) => {
    setAsking(false);
    if (id === null) window.dispatchEvent(new CustomEvent(NEW_COMPANY_EVENT));
    else setCurrent(id);
  };
  const chosen = (p: CardPurpose) => {
    setAsking(false);
    setPurpose(p);
    if (perCard && list.length > 0) setPay("new");
    else create.mutate(p);
  };

  return (
    <div className="view">
      <PageHead title={isManager ? t("cards.title") : t("cards.titleMine")} sub={t("cards.sub")}>
        <TourButton />
        {canCreate && (
          <button type="button" className="btn" data-guide="cards-new" disabled={create.isPending} onClick={addCard}>
            <Icon name="plus" size="s" />{create.isPending ? t("cards.creating") : perCard && list.length > 0 ? t("extras.addCard") : t("cards.newCard")}
          </button>
        )}
      </PageHead>

      {isCompany && isManager && !sub.live && !isUpgradeError(err) && <PlanBanner />}
      {isManager && isCompany && !hasCompanyCard && !cards.isLoading && (
        <div className="notice" role="status">
          <div className="grow"><b>{t("cards.companyCardTitle")}</b> {t("cards.companyCardText")}</div>
          <button type="button" className="btn sm" disabled={companyCard.isPending} onClick={() => { setErr(null); companyCard.mutate(); }}>{companyCard.isPending ? t("cards.creating") : t("cards.companyCardMake")}</button>
        </div>
      )}

      {verified && <VerifiedBadge domain={verified} label={t("cardx.verified")} tip={t("cardx.verifiedTip", { domain: verified })} align="start" />}
      {personal && allowance.max !== null && list.length > 0 && (
        <div className={`notice ${allowance.canAdd ? "" : "warn"}`} role="status">
          <div className="grow">{allowance.canAdd ? t("cardx.allowance", { used: list.length, max: allowance.max }) : t("cardx.allowanceFull", { max: allowance.max })}</div>
          {!allowance.canAdd && <Link className="btn sm" href="/app/billing">{t("cardx.upgrade")}</Link>}
        </div>
      )}

      {isUpgradeError(err) ? <UpgradeNotice error={err} /> : err ? <ErrorBox error={err} /> : null}

      {list.length > 0 && <CardsHero cards={list} mine={!isManager} />}
      {/* An employee has no home page, so their checklist sits here. */}
      {!isManager && <GettingStarted />}
      <TeamPrompt />

      {cards.isLoading ? (
        <SkeletonBlocks rows={3} />
      ) : cards.error ? (
        <ErrorBox error={cards.error} onRetry={() => void cards.refetch()} />
      ) : list.length === 0 ? (
        <div className="panel">
          <EmptyState title={t("cards.emptyTitle")} helpSlug="create-and-edit-your-card" action={canCreate ? <button type="button" className="btn sm" onClick={addCard}>{t("cards.createFirst")}</button> : undefined}>
            {isManager ? t("cards.emptyManager") : t("cards.emptyMember")}
          </EmptyState>
        </div>
      ) : (
        <>
        {isManager && isCompany && (
          selected.length > 0 ? (
            <SelectionBar count={selected.length} onClear={() => setSelected([])}>
              {CARD_ACTIONS.map((a) => (
                <button key={a.id} type="button" className={`btn sm ghost ${a.danger ? "danger" : ""}`} onClick={() => { setBulkErr(null); setBulk(a.id); }}>{a.label}</button>
              ))}
            </SelectionBar>
          ) : (
            <label style={{ flexDirection: "row", alignItems: "center", gap: 10, fontWeight: 600, color: "var(--ink)" }}>
              <Check checked={allSelected(selected, ids)} label={t("cards.selectAll")} onChange={(on) => setSelected(selectAll(ids, on))} />
              {t("cards.selectHint")}
            </label>
          )
        )}
        <div className={s.toolbar}>
          <label className={s.searchbox}>
            <Icon name="search" size="s" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("cards.searchPlaceholder")} aria-label={t("cards.searchLabel")} />
          </label>
          <div className={s.pillseg} role="group" aria-label={t("cards.filterStatus")}>
            {([["all", t("cards.filterAll")], ["published", t("cards.statusPublished")], ["draft", t("cards.statusDraft")]] as const).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={only === k} onClick={() => setOnly(k)}>{label}</button>
            ))}
          </div>
          <span className={s.grow} />
          <div className={s.pillseg} role="group" aria-label={t("cards.viewMode")}>
            <button type="button" aria-pressed={layout === "grid"} onClick={() => pickLayout("grid")}><Icon name="card" size="s" />{t("cards.viewGrid")}</button>
            <button type="button" aria-pressed={layout === "list"} onClick={() => pickLayout("list")}><Icon name="menu" size="s" />{t("cards.viewList")}</button>
          </div>
        </div>
        <div className={layout === "grid" ? s.grid : s.list} data-guide="cards-list">
          {canCreate && layout === "grid" && !query && only === "all" && (
            <button type="button" className={s.newtile} disabled={create.isPending} onClick={addCard}>
              <span className={s.plus}><Icon name="plus" /></span>
              <b>{create.isPending ? t("cards.creating") : perCard && list.length > 0 ? t("extras.addCard") : t("cards.newCard")}</b>
            </button>
          )}
          {shown.map((c) => {
            const at = list.indexOf(c);
            return (
            <CardTile
              key={c.id}
              card={c}
              layout={layout}
              order={orderable ? { first: at === 0, last: at === list.length - 1, up: () => reorder.mutate(moveId(ids, c.id, -1)), down: () => reorder.mutate(moveId(ids, c.id, 1)), makeDefault: () => makeDefault.mutate(c.id) } : null}
              manager={isManager}
              extras={perCard && purchases.isSuccess ? { purchase: purchaseOf(c.id), pay: () => setPay({ id: c.id, name: c.name }), manage: () => setManage({ id: c.id, name: c.name }) } : null}
              selectable={isManager && isCompany}
              checked={selected.includes(c.id)}
              onCheck={() => setSelected((sel) => toggleId(sel, c.id))}
              busy={setPublished.isPending || duplicate.isPending}
              onCopy={() => void copyLink(c.public_url, c.status === "draft")}
              onPublish={(publish) => { setErr(null); setPublished.mutate({ id: c.id, publish }); }}
              onDuplicate={() => { setErr(null); duplicate.mutate(c.id); }}
              onDelete={() => { if (window.confirm(t("cards.confirmDelete", { name: c.name || t("cards.thisCard") }))) remove.mutate(c.id); }}
            />
            );
          })}
        </div>
        {shown.length === 0 && (
          <div className="panel"><EmptyState title={t("cards.noMatch")}>{t("cards.noMatchText")}</EmptyState></div>
        )}
        </>
      )}

      {bulk && bulkDef && (
        <BulkActionDialog
          kind="cards"
          action={bulk}
          actionLabel={bulkDef.label}
          count={selected.length}
          danger={bulkDef.danger}
          pending={runBulk.isPending}
          error={bulkErr}
          onCancel={() => setBulk(null)}
          onRun={() => runBulk.mutate({ action: bulk, ids: selected })}
        />
      )}
      {bulkResult && <ResultsDialog result={bulkResult} onClose={() => setBulkResult(null)} />}
      {asking && <NewCardChoice companies={workspaces.filter((w) => w.kind === "company").map((w) => ({ id: w.id, name: w.name }))} onPick={chosen} onCompany={companyChosen} onClose={() => setAsking(false)} />}
      {pay && <PayScreen wsId={current.id} card={pay === "new" ? null : pay} purpose={purpose} preselect={pay === "new" && purpose === "home_business" ? ["products", "booking"] : []} onClose={() => setPay(null)} />}
      {manage && <ManageExtras wsId={current.id} card={manage} onClose={() => setManage(null)} />}
    </div>
  );
}
