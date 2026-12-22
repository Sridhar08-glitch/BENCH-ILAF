"use client";

// The owner's products on one screen: pick a card, then add, edit, hide, reorder and delete its products. The rows and every save
// are the card editor's own (ProductRow and commerceApi), so the two places always agree.
import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { PageHead, SkeletonBlocks, ErrorBox, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { EmptyState } from "@/components/guide/EmptyState";
import { ProductRow, MAX_PRODUCTS } from "@/components/editor/content/ProductsForm";
import c from "@/components/editor/content/content.module.css";
import { DiscountCodesPanel } from "@/components/commerce/DiscountCodesPanel";
import { StoreSettingsPanel } from "@/components/commerce/StoreSettingsPanel";
import { MarketplacePanel } from "@/components/commerce/MarketplacePanel";
import { ShopAutomationPanel } from "@/components/commerce/ShopAutomationPanel";
import { categoryList, filterProducts } from "@/lib/commerce/catalog";
import { LimitCounter, LockedAdd } from "@/components/extras/ExtraLock";
import { ManageExtras } from "@/components/extras/ManageExtras";
import { commerceApi, commerceKeys, type Product } from "@/lib/api-commerce";
import { contentApi, contentKeys, defaultSectionData } from "@/lib/api-content";
import { commerceCards } from "@/lib/card-order";
import { isUpgradeError } from "@/lib/api";
import { extrasKeys } from "@/lib/extras/api";
import { useCatalogue, useEntitlements } from "@/lib/extras/hooks";
import { atLimit, counterOf, sectionLocked } from "@/lib/extras/logic";
import { SellingNotForIndividual, isNotForIndividual } from "@/components/commerce/SellingNotForIndividual";
import { useCards } from "@/lib/hooks";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import type { ProductsLayout } from "@/lib/public-api";

export default function ProductsPage() {
  const { current, isManager, isCompany, user } = useWs();
  const { t } = useI18n();
  const cards = useCards(current.id);
  const mine = commerceCards(cards.data ?? [], user.id, isManager);
  const [picked, setPicked] = useState<string | null>(null);
  const card = mine.find((x) => x.id === picked) ?? mine[0] ?? null;
  return (
    <div className="view">
      <PageHead title={t("commerce.productsPageTitle")} sub={t("commerce.productsPageSub")} />
      {cards.isLoading ? (
        <SkeletonBlocks rows={3} />
      ) : cards.error ? (
        <ErrorBox error={cards.error} onRetry={() => void cards.refetch()} />
      ) : user.account_type === "individual" ? (
        <SellingNotForIndividual />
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
          <CardProducts key={card.id} cardId={card.id} cardName={card.name} wsId={card.workspace_id} personal={!isCompany} />
        </>
      )}
    </div>
  );
}

function CardProducts({ cardId, cardName, wsId, personal }: { cardId: string; cardName: string; wsId: string; personal: boolean }) {
  const { t, number } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: commerceKeys.products(cardId), queryFn: () => commerceApi.products(cardId) });
  const sectionsQ = useQuery({ queryKey: contentKeys.sections(cardId), queryFn: () => contentApi.sections(cardId) });
  const entQ = useEntitlements(cardId, personal);
  const ent = personal ? entQ.data ?? null : null;
  const cat = useCatalogue(personal);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notForIndividual, setNotForIndividual] = useState(false);
  const [buy, setBuy] = useState<{ extra: string | null } | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  // A restaurant or cafe card (restaurant mode in its shop settings): its rows get the "available today" switch and the dish tags.
  const venue = useQuery({ queryKey: commerceKeys.storeSettings(cardId), queryFn: () => commerceApi.storeSettings(cardId) }).data?.venue_mode === "restaurant";
  const list = (q.data ?? []).slice().sort((a, b) => a.order - b.order);
  const categories = categoryList(list);
  const pickedCategory = categories.includes(category) ? category : "";
  const filtering = query.trim() !== "" || pickedCategory !== "";
  const shown = filtering ? filterProducts(list, { query, category: pickedCategory }) : list;
  const counter = counterOf(ent, "products");
  const full = atLimit(counter);
  const locked = sectionLocked("products", ent);
  const section = (sectionsQ.data ?? []).find((s) => s.kind === "products") ?? null;
  const layout = ((section?.data as { layout?: ProductsLayout } | undefined)?.layout ?? "grid") as ProductsLayout;
  const current = () => qc.getQueryData<Product[]>(commerceKeys.products(cardId)) ?? [];
  const setList = (next: Product[]) => {
    const before = current().length;
    qc.setQueryData(commerceKeys.products(cardId), next);
    // The "n of m products" counter comes from the card's entitlements: refresh it when a product is added or removed.
    if (next.length !== before) void qc.invalidateQueries({ queryKey: extrasKeys.entitlements(cardId) });
  };

  async function add() {
    setBusy(true);
    try {
      // The card shows products through a products block; make it when the card has none yet.
      // Ask the server again instead of trusting the list on screen: if that list is still loading (or is stale), a card that
      // already has a products block must not get a second one.
      const fresh = await qc.fetchQuery({ queryKey: contentKeys.sections(cardId), queryFn: () => contentApi.sections(cardId), staleTime: 0 });
      const existing = fresh.filter((x) => x.kind === "products").sort((x, y) => x.order - y.order)[0] ?? null;
      let sectionId = existing?.id ?? section?.id ?? null;
      if (!sectionId) {
        const made = await contentApi.createSection(cardId, "products", defaultSectionData("products", ""));
        sectionId = made.id;
        void qc.invalidateQueries({ queryKey: contentKeys.sections(cardId) });
      }
      const made = await commerceApi.createProduct(cardId, { title: t("commerce.newProduct"), price: "0.00", section_id: sectionId, order: list.length });
      setList([...current(), made]);
      setOpen(made.id);
    } catch (e) {
      if (isNotForIndividual(e)) setNotForIndividual(true);
      else if (isUpgradeError(e)) setBuy({ extra: "products" });
      else toast(apiErrorText(e, t, "commerce.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function move(index: number, by: -1 | 1) {
    const to = index + by;
    if (to < 0 || to >= list.length) return;
    const next = list.slice();
    [next[index], next[to]] = [next[to], next[index]];
    const renumbered = next.map((p, i) => ({ ...p, order: i }));
    const changed = renumbered.filter((p) => list.find((x) => x.id === p.id)?.order !== p.order);
    setList(renumbered);
    try {
      await Promise.all(changed.map((p) => commerceApi.updateProduct(cardId, p.id, { order: p.order })));
    } catch (e) {
      toast(apiErrorText(e, t, "commerce.saveFailed"));
      void q.refetch();
    }
  }

  if (notForIndividual) return <SellingNotForIndividual />;
  if (q.isLoading) return <SkeletonBlocks rows={3} />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const canAdd = !busy && !full && !locked && list.length < MAX_PRODUCTS && !sectionsQ.isLoading;
  return (
    <>
    <div className="panel card">
      {locked && <p className="hint">{t("commerce.productsLockedText")}</p>}
      {locked && <LockedAdd kind="products" cat={cat.data} ent={ent} onBuy={(extra) => setBuy({ extra })} />}
      {!locked && <LimitCounter unit="products" ent={ent} cat={cat.data} onBuy={(extra) => setBuy({ extra })} />}
      {list.length === 0 && !locked && (
        <EmptyState title={t("commerce.productsEmptyTitle")} action={<button type="button" className="btn" disabled={!canAdd} onClick={() => void add()}><Icon name="plus" size="s" />{t("commerce.addProduct")}</button>}>
          {t("commerce.productsEmptyText")}
        </EmptyState>
      )}
      {list.length > 1 && (
        <div className="row" style={{ gap: 8, marginBlockEnd: 12, flexWrap: "wrap" }} data-products-filter>
          <input type="search" dir="auto" style={{ flex: 1, minWidth: 180 }} value={query} placeholder={t("commerce.searchProducts")} aria-label={t("commerce.searchProducts")} onChange={(e) => setQuery(e.target.value)} />
          {categories.length > 0 && (
            <select value={pickedCategory} aria-label={t("commerce.filterCategory")} onChange={(e) => setCategory(e.target.value)}>
              <option value="">{t("commerce.filterAllCategories")}</option>
              {categories.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          )}
        </div>
      )}
      {filtering && shown.length === 0 && <p className="hint" role="status">{t("commerce.searchNone")}</p>}
      <div className={c.rows}>
        {shown.map((p) => {
          const i = list.findIndex((x) => x.id === p.id);
          return (
          <div key={p.id} style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <ProductRow cardId={cardId} product={p} layout={layout} open={open === p.id} disabled={false} venue={venue}
                onToggle={() => setOpen(open === p.id ? null : p.id)}
                onSaved={(next) => setList(current().map((x) => (x.id === next.id ? next : x)))}
                onDeleted={() => { setList(current().filter((x) => x.id !== p.id)); setOpen(null); }} />
            </div>
            <div className={c.tools}>
              <button type="button" className={c.iconbtn} disabled={filtering || i === 0} aria-label={t("content.moveUp")} onClick={() => void move(i, -1)}><Icon name="down" size="s" style={{ transform: "rotate(180deg)" }} /></button>
              <button type="button" className={c.iconbtn} disabled={filtering || i === list.length - 1} aria-label={t("content.moveDown")} onClick={() => void move(i, 1)}><Icon name="down" size="s" /></button>
            </div>
          </div>
          );
        })}
      </div>
      {list.length > 0 && (
        <div className="row" style={{ marginBlockStart: 12 }}>
          <button type="button" className="btn" disabled={!canAdd} onClick={() => void add()}><Icon name="plus" size="s" />{t("commerce.addProduct")}</button>
          {!counter && <span className="hint">{t("commerce.productsCount", { n: number(list.length), max: number(MAX_PRODUCTS) })}</span>}
        </div>
      )}
      {buy && <ManageExtras wsId={wsId} card={{ id: cardId, name: cardName }} focus={buy.extra} onClose={() => setBuy(null)} />}
    </div>
    {!locked && <StoreSettingsPanel cardId={cardId} />}
    {!locked && <MarketplacePanel cardId={cardId} wsId={wsId} />}
    {!locked && list.length > 0 && <DiscountCodesPanel cardId={cardId} />}
    {!locked && list.length > 0 && <ShopAutomationPanel cardId={cardId} />}
    </>
  );
}
