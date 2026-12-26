"use client";

// Customers of a shop, built from its orders: who orders again, how much they spent, and a quick way to message them on WhatsApp
// or send them one of the shop's discount codes.
import Link from "next/link";
import { useMemo, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import s from "@/components/leads/leads.module.css";
import { ErrorBox, PageHead, SkeletonBlocks, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { StoreTabs } from "@/components/commerce/StoreTabs";
import { EmptyState } from "@/components/guide/EmptyState";
import { Dialog } from "@/components/ops/shared";
import { EraseCustomerBlock, LabelsEditor, LoyaltyBlock, MessageDialog } from "@/components/commerce/CustomerExtras";
import { commerceApi, commerceKeys, type Customer } from "@/lib/api-commerce";
import { activeCodes, CUSTOMER_SORTS, customerQuery, customerTag, discountCodeLink, offerText, SORT_NAME, totalsText, whatsappTo, type CustomerSort } from "@/lib/commerce/customers";
import { ORDER_STATUS_NAME } from "@/lib/commerce/names";
import { minor } from "@/lib/commerce/receipt";
import { useCards } from "@/lib/hooks";
import { useDebounced } from "@/lib/icons-client";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";

const PAGE = 50;
const COLS = "minmax(0,1.6fr) 90px 130px 120px";

export default function CustomersPage() {
  const { current, isManager } = useWs();
  const { t, number, date, money } = useI18n();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<CustomerSort>("last");
  const [page, setPage] = useState(1);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [label, setLabel] = useState("");
  const [offers, setOffers] = useState(false);
  const [messaging, setMessaging] = useState(false);
  const dq = useDebounced(q.trim(), 300);
  const query = customerQuery({ q: dq, sort, card: "", page, label, offers }, PAGE);
  const list = useQuery({ queryKey: commerceKeys.customers(current.id, query), queryFn: () => commerceApi.customers(current.id, query), enabled: isManager, placeholderData: (p) => p });
  const rows = list.data?.results ?? [];
  const total = list.data?.count ?? 0;

  async function exportCsv() {
    setExporting(true);
    try {
      await commerceApi.downloadCustomersCsv(current.id, customerQuery({ q: dq, sort, card: "", page: 1, label, offers }, PAGE));
    } catch (e) {
      toast(apiErrorText(e, t, "commerce.custExportFailed"));
    } finally {
      setExporting(false);
    }
  }

  if (!isManager) return <div className="view"><EmptyState title={t("commerce.custOwnersOnly")}>{t("commerce.custOwnersOnlyText")}</EmptyState></div>;
  return (
    <div className="view">
      <PageHead title={t("commerce.custTitle")} sub={t("commerce.custSub")}>
        <button type="button" className="btn ghost" onClick={() => setMessaging(true)} data-message-customers>{t("commerce.msgOpen")}</button>
        <button type="button" className="btn ghost" disabled={exporting} onClick={() => void exportCsv()}><Icon name="download" size="s" />{t("commerce.custExport")}</button>
      </PageHead>
      <StoreTabs />

      <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
        <input type="search" className="grow" style={{ minWidth: 200 }} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder={t("commerce.custSearch")} aria-label={t("commerce.custSearch")} />
        <label className="chkrow">
          <span className="hint">{t("commerce.custSort")}</span>
          <select value={sort} onChange={(e) => { setSort(e.target.value as CustomerSort); setPage(1); }}>
            {CUSTOMER_SORTS.map((k) => <option key={k} value={k}>{t(SORT_NAME[k])}</option>)}
          </select>
        </label>
        {(list.data?.all_labels?.length ?? 0) > 0 && (
          <label className="chkrow">
            <span className="hint">{t("commerce.labelFilter")}</span>
            <select value={label} onChange={(e) => { setLabel(e.target.value); setPage(1); }}>
              <option value="">{t("commerce.labelAll")}</option>
              {list.data?.all_labels?.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
        )}
        <label className="chkrow">
          <input type="checkbox" className="chk" checked={offers} onChange={(e) => { setOffers(e.target.checked); setPage(1); }} />
          <span>{t("commerce.offersFilter")}</span>
        </label>
      </div>

      <div className={s.rowStack}>
        <div className={`trow h ${s.rowHead}`} style={{ ["--cols" as string]: COLS }}>
          <span>{t("commerce.custColCustomer")}</span><span className="hide-sm">{t("commerce.custColOrders")}</span><span className="hide-sm">{t("commerce.custColSpent")}</span><span>{t("commerce.custColLast")}</span>
        </div>
        {list.isLoading ? (
          <SkeletonBlocks rows={4} />
        ) : list.error ? (
          <ErrorBox error={list.error} onRetry={() => void list.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title={dq ? t("commerce.custNoMatch") : t("commerce.custEmpty")} helpSlug={dq ? undefined : "customers"} action={dq ? undefined : <Link className="btn sm" href="/app/share"><Icon name="share" size="s" />{t("commerce.custEmptyAction")}</Link>}>{dq ? t("commerce.custNoMatchText") : t("commerce.custEmptyText")}</EmptyState>
        ) : (
          rows.map((c, idx) => (
            <div key={c.phone_key} className={s.rowCard} style={{ ["--cols" as string]: COLS, animationDelay: `${Math.min(idx, 8) * 0.04}s` }}>
              <div style={{ minWidth: 0 }}>
                <button type="button" className="linkbtn" style={{ background: "none", border: 0, padding: 0, font: "inherit", cursor: "pointer", textAlign: "start" }} onClick={() => setOpenKey(c.phone_key)} aria-label={t("commerce.custOpen", { name: c.name })}>
                  <b dir="auto">{c.name}</b>
                </button>
                <div className="hint"><span className="ltr">{c.phone}</span> · {t(customerTag(c))}{c.marketing_ok ? ` · ${t("commerce.offersYes")}` : ""}</div>
                {(c.labels?.length ?? 0) > 0 && <div className="row" style={{ gap: 4, flexWrap: "wrap", marginBlockStart: 2 }}>{c.labels?.map((l) => <span key={l} className="pill" dir="auto">{l}</span>)}</div>}
                <div className="only-sm hint">{t("commerce.custOrdersN", { n: number(c.orders) })} · {totalsText(c, money)}</div>
              </div>
              <span className="hide-sm" style={{ fontVariantNumeric: "tabular-nums" }}>{number(c.orders)}</span>
              <b className="hide-sm" style={{ fontVariantNumeric: "tabular-nums", overflowWrap: "anywhere" }}>{totalsText(c, money)}</b>
              <span className="hint">{date(c.last_order_at, { day: "numeric", month: "short", year: "numeric" })}</span>
            </div>
          ))
        )}
        {total > PAGE && (
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="hint">{t("contacts.pageRange", { from: number((page - 1) * PAGE + 1), to: number(Math.min(total, page * PAGE)), total: number(total) })}</span>
            <div className="row">
              <button type="button" className="btn ghost sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t("common.previous")}</button>
              <button type="button" className="btn ghost sm" disabled={page * PAGE >= total} onClick={() => setPage((p) => p + 1)}>{t("common.next")}</button>
            </div>
          </div>
        )}
      </div>

      {messaging && <MessageDialog wsId={current.id} labels={list.data?.all_labels ?? []} initialLabel={label} onClose={() => setMessaging(false)} />}
      {openKey && <CustomerDrawer wsId={current.id} phoneKey={openKey} summary={rows.find((c) => c.phone_key === openKey) ?? null} onClose={() => setOpenKey(null)} />}
    </div>
  );
}

function CustomerDrawer({ wsId, phoneKey, summary, onClose }: { wsId: string; phoneKey: string; summary: Customer | null; onClose: () => void }) {
  const { t, date, money } = useI18n();
  const cards = useCards(wsId);
  const [erased, setErased] = useState(false);
  const detail = useQuery({ queryKey: commerceKeys.customer(wsId, phoneKey), queryFn: () => commerceApi.customer(wsId, phoneKey), enabled: !erased });
  const c = detail.data ?? summary;
  // The shop's codes, from every card that has any; only the ones that can be used today are offered.
  const codeQueries = useQueries({
    queries: (cards.data ?? []).slice(0, 10).map((card) => ({ queryKey: commerceKeys.discountCodes(card.id), queryFn: () => commerceApi.discountCodes(card.id), staleTime: 60_000 })),
  });
  const today = new Date().toISOString().slice(0, 10);
  const codes = useMemo(() => {
    const seen = new Set<string>();
    return activeCodes(codeQueries.flatMap((qy) => qy.data ?? []), today).filter((x) => (seen.has(x.code) ? false : (seen.add(x.code), true)));
  }, [codeQueries, today]);
  const [pick, setPick] = useState("");
  const chosen = codes.find((x) => x.code === pick) ?? null;
  const history = detail.data?.history ?? [];
  const shop = history[0]?.card_name ?? "";
  const template = (v: { name: string; code: string; offer: string; shop: string }) => t("commerce.custCodeMsg", v);
  const sendLink = c && chosen ? discountCodeLink(c.phone, template, { name: c.name, code: chosen.code, offer: offerText(chosen, (v) => money(minor(v), c.currency)), shop }) : null;
  const hi = c ? whatsappTo(c.phone) : null;
  return (
    <Dialog title={c?.name ?? t("commerce.custTitle")} onClose={onClose} wide footer={<button type="button" className="btn" onClick={onClose}>{t("common.close")}</button>}>
      <div className="pane">
        {c && (
          <div>
            <div className="row" style={{ gap: 12, flexWrap: "wrap", overflowWrap: "anywhere" }}>
              <a className="ltr" href={`tel:${c.phone}`}>{c.phone}</a>
              {c.email && <a className="ltr" href={`mailto:${c.email}`}>{c.email}</a>}
              {hi && <a className="btn ghost sm" href={hi} target="_blank" rel="noopener noreferrer" data-customer-whatsapp>{t("commerce.custWhatsapp")}</a>}
            </div>
            <div className="hint" style={{ marginBlockStart: 6 }}>
              {t(customerTag(c))} · {t("commerce.custOrdersN", { n: c.orders })} · {t("commerce.custSpent", { amount: totalsText(c, money) })} · {t("commerce.custFirstOn", { date: date(c.first_order_at) })} · {t("commerce.custLastOn", { date: date(c.last_order_at) })}
            </div>
          </div>
        )}

        {c && <LabelsEditor wsId={wsId} phoneKey={phoneKey} labels={detail.data?.labels ?? c.labels ?? []} />}
        {c && (c.marketing_ok ? <div className="hint" data-offers-yes>{t("commerce.offersYesLong")}</div> : null)}
        <LoyaltyBlock wsId={wsId} phoneKey={phoneKey} cards={detail.data?.loyalty ?? []} />

        <div>
          <b>{t("commerce.custSendCode")}</b>
          {codes.length === 0 ? (
            <div className="hint">{t("commerce.custNoCodes")}</div>
          ) : (
            <div className="row" style={{ gap: 8, flexWrap: "wrap", marginBlockStart: 6 }}>
              <select style={{ maxInlineSize: "100%" }} value={pick} onChange={(e) => setPick(e.target.value)} aria-label={t("commerce.custPickCode")}>
                <option value="">{t("commerce.custPickCode")}</option>
                {codes.map((x) => <option key={x.id} value={x.code}>{x.code} · {offerText(x, (v) => money(minor(v), c?.currency ?? ""))}</option>)}
              </select>
              {sendLink ? <a className="btn sm" href={sendLink} target="_blank" rel="noopener noreferrer" data-send-code>{t("commerce.custSendCode")}</a> : <button type="button" className="btn sm" disabled>{t("commerce.custSendCode")}</button>}
            </div>
          )}
        </div>

        <div>
          <b>{t("commerce.custHistory")}</b>
          {detail.isLoading ? <SkeletonBlocks rows={2} /> : detail.error ? <ErrorBox error={detail.error} onRetry={() => void detail.refetch()} /> : (
            history.map((o) => (
              <div key={o.id} className="row" style={{ justifyContent: "space-between", padding: "4px 0", gap: 8, flexWrap: "wrap", overflowWrap: "anywhere" }} data-customer-order>
                <span><b>{o.number}</b> · {date(o.created_at, { day: "numeric", month: "short", year: "numeric" })} · {t(ORDER_STATUS_NAME[o.status])}</span>
                <span style={{ fontVariantNumeric: "tabular-nums" }}>{money(minor(o.total), o.currency)}</span>
              </div>
            ))
          )}
        </div>

        {c && <EraseCustomerBlock wsId={wsId} name={c.name} phone={c.phone} email={c.email} onErased={() => { setErased(true); onClose(); }} />}
      </div>
    </Dialog>
  );
}
