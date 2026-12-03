"use client";

// "Manage extras" for ONE card: what the card has and when it renews, add an extra (the unused part of the year is charged now),
// remove one (the unused part is credited at the next renewal) and the renewal switch. A card that is not bought yet shows the pay screen.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorBox, UpgradeNotice, useToast } from "@/components/app/ui";
import { Switch } from "@/components/app/Switch";
import { isUpgradeError, ApiError } from "@/lib/api";
import { extrasApi, extrasKeys, type Extra, type Purchase, type PurchaseExtra } from "@/lib/extras/api";
import { useCatalogue } from "@/lib/extras/hooks";
import { addable, extraDescription, extraName, isPaid } from "@/lib/extras/logic";
import { keys } from "@/lib/hooks";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { ExtrasDialog } from "./ExtrasDialog";
import { PayScreen } from "./PayScreen";
import { limitText, useUnitName } from "./text";
import x from "./extras.module.css";

interface Props {
  wsId: string;
  card: { id: string; name: string };
  /** The extra a lock asked for: it is shown first and marked. */
  focus?: string | null;
  onClose: () => void;
}

export function ManageExtras({ wsId, card, focus, onClose }: Props) {
  const { t } = useI18n();
  const q = useQuery<Purchase | null>({
    queryKey: extrasKeys.purchase(card.id),
    queryFn: () => extrasApi.purchase(card.id).catch((e) => {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }),
  });
  if (q.isLoading) {
    return <ExtrasDialog name="manage" title={t("extras.manageTitle", { name: card.name || t("cards.thisCard") })} onClose={onClose}><div className="skeleton" style={{ height: 140 }} /></ExtrasDialog>;
  }
  if (q.error) {
    return <ExtrasDialog name="manage" title={t("extras.manageTitle", { name: card.name || t("cards.thisCard") })} onClose={onClose}><ErrorBox error={q.error} onRetry={() => void q.refetch()} /></ExtrasDialog>;
  }
  // A card that was never bought (free trial, unpaid) has no extras: choose and pay for it first.
  if (!isPaid(q.data)) return <PayScreen wsId={wsId} card={card} preselect={focus ? [focus] : []} onClose={onClose} />;
  return <Manage wsId={wsId} card={card} purchase={q.data!} focus={focus ?? null} onClose={onClose} />;
}

function Manage({ wsId, card, purchase, focus, onClose }: { wsId: string; card: { id: string; name: string }; purchase: Purchase; focus: string | null; onClose: () => void }) {
  const { t, locale, money, date, number } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const cat = useCatalogue();
  const unitName = useUnitName();
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const day = (d: string | null) => (d ? date(d, { day: "numeric", month: "long", year: "numeric" }) : "-");

  const refresh = (p: Purchase) => {
    qc.setQueryData(extrasKeys.purchase(card.id), p);
    void qc.invalidateQueries({ queryKey: extrasKeys.purchases(wsId) });
    void qc.invalidateQueries({ queryKey: extrasKeys.entitlements(card.id) });
    void qc.invalidateQueries({ queryKey: keys.cards(wsId) });
    void qc.invalidateQueries({ queryKey: ["products", card.id] });
  };

  const add = useMutation({
    mutationFn: (e: Extra) => extrasApi.addExtra(card.id, e.code),
    onMutate: (e) => { setErr(null); setBusy(e.code); },
    onSuccess: (r) => {
      refresh(r.purchase);
      toast(r.charged_minor > 0 ? t("extras.addedCharged", { name: extraName(r.added, locale), amount: money(r.charged_minor, r.currency) }) : t("extras.added", { name: extraName(r.added, locale) }));
    },
    onError: setErr,
    onSettled: () => setBusy(null),
  });
  const remove = useMutation({
    mutationFn: (e: PurchaseExtra) => extrasApi.removeExtra(card.id, e.code),
    onMutate: (e) => { setErr(null); setBusy(e.code); },
    onSuccess: (r, e) => {
      refresh(r.purchase);
      toast(r.credit_minor > 0 ? t("extras.removedCredit", { name: extraName(e, locale), amount: money(r.credit_minor, r.currency) }) : t("extras.removed", { name: extraName(e, locale) }));
    },
    onError: setErr,
    onSettled: () => setBusy(null),
  });
  const auto = useMutation({
    mutationFn: (on: boolean) => extrasApi.setAutoRenew(card.id, on),
    onSuccess: refresh,
    onError: (e) => toast(apiErrorText(e, t, "extras.autoFailed")),
  });
  const renew = useMutation({
    mutationFn: () => extrasApi.renew(card.id),
    onSuccess: (r) => window.location.assign(r.checkout_url),
    onError: setErr,
  });

  const owned = purchase.extras.filter((e) => e.live || e.pending);
  const more = cat.data ? addable(cat.data, purchase) : [];
  const ordered = focus ? [...more.filter((e) => e.code === focus), ...more.filter((e) => e.code !== focus)] : more;
  const cur = purchase.currency;

  return (
    <ExtrasDialog name="manage" title={t("extras.manageTitle", { name: card.name || purchase.card_name || t("cards.thisCard") })} sub={t("extras.manageSub")} onClose={onClose}>
      {isUpgradeError(err) ? <UpgradeNotice error={err} /> : err ? <ErrorBox error={err} /> : null}

      <div className="panel card" style={{ gap: 8 }} data-purchase-status={purchase.status}>
        <div className="li"><div className="t"><small>{t("extras.manageRenews")}</small><b data-testid="card-renewal">{day(purchase.paid_until)}</b></div></div>
        <div className="li"><div className="t"><small>{t("extras.manageYearly")}</small><b>{money(purchase.total_minor, cur)}</b></div></div>
        {purchase.price_will_change && <p className="hint" role="status">{t("extras.managePriceChange", { amount: money(purchase.next_renewal_total_minor, cur) })}</p>}
        {purchase.payment_failed && <p className="hint" role="alert" style={{ color: "var(--danger)" }}>{t("billing.paymentFailedText")}</p>}
        {purchase.renews_at !== null || purchase.auto_renew ? (
          <div className="toggle first">
            <div>{t("extras.autoRenew")}<small>{t("extras.autoRenewHint", { date: day(purchase.renews_at ?? purchase.paid_until) })}</small></div>
            <Switch checked={purchase.auto_renew && !purchase.cancel_at_period_end} disabled={auto.isPending} label={t("extras.autoRenew")} onChange={(on) => auto.mutate(on)} />
          </div>
        ) : (
          <div><button type="button" className="btn ghost sm" disabled={renew.isPending} onClick={() => { setErr(null); renew.mutate(); }}>{renew.isPending ? t("extras.payOpening") : t("extras.renewNow")}</button></div>
        )}
      </div>

      <p className={x.section}>{t("extras.manageOnCard")}</p>
      <ul className={x.list}>
        <li className={`${x.item} ${x.base}`}>
          <span className={x.fixed} aria-hidden="true">&#10003;</span>
          <span className={x.what}><b dir="auto">{extraName(purchase.base, locale)}</b><small>{t("extras.manageBase")}</small></span>
          <span className={x.price}>{money(purchase.base.price_minor, cur)}</span>
        </li>
        {owned.map((e) => (
          <li key={e.code} className={x.item} data-extra={e.code} data-owned="true" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
            <span className={x.what}>
              <b dir="auto">{extraName(e, locale)}{e.complimentary && <span className={`${x.tag} ${x.ok}`}>{t("extras.complimentary", { date: day(e.ends_at) })}</span>}{e.pending && <span className={`${x.tag} ${x.warn}`}>{t("extras.pending")}</span>}</b>
              {e.limit_value !== null && <small className={x.limit}>{limitText(t, { kind: e.kind, limit_value: e.limit_value, limit_unit: e.limit_unit }, unitName, number)}</small>}
            </span>
            <span className={x.rowbtn}>
              <span className={x.price}>{e.complimentary ? t("extras.free") : money(e.total_minor, e.currency)}</span>
              <button type="button" className="btn ghost sm" disabled={busy !== null} aria-label={t("extras.removeNamed", { name: extraName(e, locale) })}
                onClick={() => { if (window.confirm(t("extras.removeConfirm", { name: extraName(e, locale) }))) remove.mutate(e); }}>
                {busy === e.code && remove.isPending ? t("extras.payOpening") : t("extras.remove")}
              </button>
            </span>
          </li>
        ))}
      </ul>

      <p className={x.section}>{t("extras.manageAvailable")}</p>
      {cat.isLoading ? <div className="skeleton" style={{ height: 80 }} /> : ordered.length === 0 ? <p className="hint">{t("extras.manageNone")}</p> : (
        <ul className={x.list}>
          {ordered.map((e) => (
            <li key={e.code} className={x.item} data-extra={e.code} data-on={focus === e.code} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
              <span className={x.what}>
                <b dir="auto">{extraName(e, locale)}</b>
                <small dir="auto">{extraDescription(e, locale)}</small>
                {e.limit_value !== null && <small className={x.limit}>{limitText(t, e, unitName, number)}</small>}
              </span>
              <span className={x.rowbtn}>
                <span className={x.price}>{money(e.price_minor, e.currency)}<small>{t("extras.perYear")}</small></span>
                <button type="button" className="btn sm" disabled={busy !== null} aria-label={t("extras.addNamed", { name: extraName(e, locale) })} onClick={() => add.mutate(e)}>
                  {busy === e.code && add.isPending ? t("extras.payOpening") : t("extras.add")}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="hint">{t("extras.manageProrate")}</p>
    </ExtrasDialog>
  );
}
