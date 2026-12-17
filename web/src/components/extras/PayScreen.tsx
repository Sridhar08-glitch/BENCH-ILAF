"use client";

// "Add card": the pay screen of ONE card. The base card price, a tick box for every extra with its limit and price, the running
// total and a pay button that opens the checkout. Nothing here touches any other card. Personal workspaces only.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { ErrorBox, UpgradeNotice } from "@/components/app/ui";
import { AnimatedMoney } from "@/components/billing/AnimatedMoney";
import bl from "@/components/billing/billing.module.css";
import { isUpgradeError } from "@/lib/api";
import { extrasApi, extrasKeys, type Extra } from "@/lib/extras/api";
import { useCatalogue } from "@/lib/extras/hooks";
import { buyExtras, extraDescription, extraName, order, packBlocked, toggleExtra, totals } from "@/lib/extras/logic";
import { keys } from "@/lib/hooks";
import { useDebounced } from "@/lib/icons-client";
import { useI18n } from "@/lib/i18n/client";
import { ExtrasDialog } from "./ExtrasDialog";
import { limitText, useUnitName } from "./text";
import x from "./extras.module.css";

interface Props {
  wsId: string;
  /** An existing card that is not bought yet (a free trial or unpaid card). Without it a new card is made when paid. */
  card?: { id: string; name: string } | null;
  /** What a brand new card is for, chosen before this screen opened. */
  purpose?: "individual" | "home_business";
  /** Extras ticked when the screen opens (the one a lock asked for). */
  preselect?: string[];
  onClose: () => void;
}

export function PayScreen({ wsId, card, purpose, preselect = [], onClose }: Props) {
  const { t, locale, money, number } = useI18n();
  const qc = useQueryClient();
  const cat = useCatalogue();
  const unitName = useUnitName();
  const [picked, setPicked] = useState<string[]>(preselect);
  const [err, setErr] = useState<unknown>(null);

  const all = useMemo(() => (cat.data?.extras ?? []).filter((e) => e.active && e.kind !== "base"), [cat.data]);
  const selected = useMemo(() => order(picked, all), [picked, all]);
  const local = totals(cat.data?.base ?? null, selected, all);
  const body = { ...(card ? { card_id: card.id } : {}), extras: buyExtras(selected) };
  // The server prices the choice too; its total is the one that is charged. Ticking fast sends one call, not one per tick.
  const bodyKey = useDebounced(JSON.stringify(body), 300);
  const settled = bodyKey === JSON.stringify(body);
  const quote = useQuery({
    queryKey: extrasKeys.quote(wsId, bodyKey),
    queryFn: () => extrasApi.quote(wsId, JSON.parse(bodyKey) as typeof body),
    enabled: !!cat.data,
    placeholderData: (p) => p,
    retry: false,
  });
  // The server's price is shown once it has answered for the current choice; until then (or when it cannot answer) our own sum is shown.
  const fresh = !!quote.data && settled && !quote.isFetching && !quote.isError;
  const total = fresh ? quote.data!.total_minor : local.total;
  const currency = cat.data?.base.currency ?? "QAR";

  const pay = useMutation({
    mutationFn: () => extrasApi.buy(wsId, { ...(card ? { card_id: card.id } : purpose ? { purpose } : {}), extras: buyExtras(selected) }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: keys.workspaces });
      void qc.invalidateQueries({ queryKey: extrasKeys.purchases(wsId) });
      void qc.invalidateQueries({ queryKey: keys.cards(wsId) });
      window.location.assign(r.checkout_url);
    },
    onError: setErr,
  });

  const base = cat.data?.base;
  // One line for the card and one for each ticked extra: the server's lines when it has answered, otherwise the catalogue's own prices.
  const lines = useMemo(() => {
    if (fresh) return quote.data!.lines.map((l) => ({ code: l.code, name: locale === "ar" ? l.name_ar || l.name_en : l.name_en, quantity: l.quantity, total: l.total_minor, once: l.interval !== "year" }));
    const own = base ? [{ code: base.code, name: extraName(base, locale), quantity: 1, total: base.price_minor, once: base.interval !== "year" }] : [];
    for (const e of selected.map((c) => all.find((x) => x.code === c)).filter((e): e is Extra => !!e)) own.push({ code: e.code, name: extraName(e, locale), quantity: 1, total: e.price_minor, once: e.interval !== "year" });
    return own;
  }, [fresh, quote.data, base, selected, all, locale]);
  return (
    <ExtrasDialog
      name="pay"
      title={card ? t("extras.payTitleCard", { name: card.name || t("cards.thisCard") }) : t("extras.payTitle")}
      sub={t("extras.paySub")}
      onClose={onClose}
      footer={
        <>
          <div className={x.total}>
            <span>{t("extras.payTotal")}<small> {t("extras.perYear")}</small></span>
            <b aria-live="polite" data-pay-total><AnimatedMoney minor={total} currency={currency} /></b>
          </div>
          {quote.isError && (
            <p className={bl.quoteNote} role="status">
              {t("extras.payQuoteFailed")} <button type="button" className="btn ghost sm" onClick={() => void quote.refetch()}>{t("extras.payQuoteRetry")}</button>
            </p>
          )}
          {isUpgradeError(err) ? <UpgradeNotice error={err} /> : err ? <ErrorBox error={err} /> : null}
          <button type="button" className="btn" disabled={pay.isPending || !cat.data} onClick={() => { setErr(null); pay.mutate(); }}>
            {pay.isPending ? t("extras.payOpening") : t("extras.payButton", { total: money(total, currency) })}
          </button>
        </>
      }
    >
      {cat.isLoading && <div className="skeleton" style={{ height: 120 }} />}
      {cat.error && <ErrorBox error={cat.error} onRetry={() => void cat.refetch()} />}
      {base && (
        <>
          <p className={x.section}>{t("extras.payCardHead")}</p>
          <ul className={x.list}>
            <li className={`${x.item} ${x.base}`}>
              <span className={x.fixed} aria-hidden="true"><Icon name="check" size="s" /></span>
              <span className={x.what}>
                <b>{extraName(base, locale)}</b>
                <small>{extraDescription(base, locale)}</small>
                {base.limit_value !== null && <small className={x.limit}>{limitText(t, base, unitName, number)}</small>}
              </span>
              <span className={x.price}>{money(base.price_minor, base.currency)}<small>{t("extras.perYear")}</small></span>
            </li>
          </ul>
          <p className={x.section}>{t("extras.payExtrasHead")}</p>
          <ul className={x.list} aria-label={t("extras.payExtrasHead")}>
            {all.map((e) => (
              <ExtraTick key={e.code} extra={e} checked={selected.includes(e.code)} blocked={packBlocked(e, selected, [], all)} parentName={parentName(e, all, locale)}
                onToggle={() => setPicked(toggleExtra(selected, e.code, all))} />
            ))}
          </ul>
          <p className={x.section}>{t("extras.payLinesHead")}</p>
          <ul className={bl.lines} data-pay-lines aria-label={t("extras.payLinesHead")}>
            {lines.map((l) => (
              <li key={l.code} className={bl.lineIn}>
                <span dir="auto">{l.name}{l.quantity > 1 ? ` x ${number(l.quantity)}` : ""}</span>
                <span>{money(l.total, currency)}{l.once ? <small> {t("extras.payLineOnce")}</small> : null}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </ExtrasDialog>
  );
}

function parentName(e: Extra, all: Extra[], locale: string): string {
  const parent = all.find((p) => p.code === e.code.replace(/_pack$/, ""));
  return parent ? extraName(parent, locale) : "";
}

/** One tick box: the extra's name, what it gives, its limit and its yearly price. */
function ExtraTick({ extra, checked, blocked, parentName: parent, onToggle }: { extra: Extra; checked: boolean; blocked: boolean; parentName: string; onToggle: () => void }) {
  const { t, locale, money, number } = useI18n();
  const unitName = useUnitName();
  return (
    <li className={x.item} data-on={checked} data-extra={extra.code}>
      <label>
        <input type="checkbox" checked={checked} onChange={onToggle} />
        <span className={x.what}>
          <b dir="auto">{extraName(extra, locale)}</b>
          <small dir="auto">{extraDescription(extra, locale)}</small>
          {extra.limit_value !== null && <small className={x.limit}>{limitText(t, extra, unitName, number)}</small>}
          {blocked && !checked && <small>{t("extras.payNeeds", { name: parent })}</small>}
        </span>
      </label>
      <span className={x.price}>{money(extra.price_minor, extra.currency)}<small>{extra.interval === "year" ? t("extras.perYear") : t("extras.oneTime")}</small></span>
    </li>
  );
}
