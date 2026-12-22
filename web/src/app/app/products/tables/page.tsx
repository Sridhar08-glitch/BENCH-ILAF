"use client";

// The tables of a restaurant card and their QR codes: add one table or many at once, rename, switch off, delete, and print a sheet
// (an A4 page of QR codes, each with the shop name and "Scan to order" in English and Arabic).
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { ErrorBox, PageHead, QrPreview, SkeletonBlocks, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { EmptyState } from "@/components/guide/EmptyState";
import { commerceApi, commerceKeys, type VenueTable } from "@/lib/api-commerce";
import { commerceCards } from "@/lib/card-order";
import { tableLink } from "@/lib/commerce/venue";
import { useCards } from "@/lib/hooks";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import s from "./tables.module.css";

export default function TablesPage() {
  const { current, isManager, user } = useWs();
  const { t } = useI18n();
  const cards = useCards(current.id);
  const mine = commerceCards(cards.data ?? [], user.id, isManager);
  const [picked, setPicked] = useState<string | null>(null);
  const card = mine.find((x) => x.id === picked) ?? mine[0] ?? null;
  return (
    <div className="view">
      <PageHead title={t("commerce.tbTitle")} sub={t("commerce.tbSub")}>
        <Link className="btn ghost" href="/app/products">{t("commerce.tbBack")}</Link>
      </PageHead>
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
          <CardTables key={card.id} cardId={card.id} cardName={card.name} publicUrl={card.public_url} />
        </>
      )}
    </div>
  );
}

function CardTables({ cardId, cardName, publicUrl }: { cardId: string; cardName: string; publicUrl: string }) {
  const { t, number } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: commerceKeys.storeSettings(cardId), queryFn: () => commerceApi.storeSettings(cardId) });
  const restaurant = settings.data?.venue_mode === "restaurant";
  const list = useQuery({ queryKey: commerceKeys.tables(cardId), queryFn: () => commerceApi.tables(cardId), enabled: restaurant });
  const [name, setName] = useState("");
  const [count, setCount] = useState("10");
  const [prefix, setPrefix] = useState("T");
  const [start, setStart] = useState("1");
  const refresh = () => void qc.invalidateQueries({ queryKey: commerceKeys.tables(cardId) });
  const fail = (e: unknown) => toast(apiErrorText(e, t, "commerce.tbFailed"));
  const addOne = useMutation({ mutationFn: (n: string) => commerceApi.addTable(cardId, n), onSuccess: () => { setName(""); refresh(); }, onError: fail });
  const addMany = useMutation({
    mutationFn: () => commerceApi.addTables(cardId, { count: Number(count), prefix, start: Number(start) }),
    onSuccess: (rows) => { toast(t("commerce.tbAdded", { n: number(rows.length) })); refresh(); },
    onError: fail,
  });
  const patch = useMutation({ mutationFn: (v: { id: string; name?: string; active?: boolean }) => commerceApi.updateTable(cardId, v.id, { name: v.name, active: v.active }), onSuccess: refresh, onError: fail });
  const remove = useMutation({ mutationFn: (id: string) => commerceApi.deleteTable(cardId, id), onSuccess: refresh, onError: fail });
  const rows = list.data ?? [];
  const countBad = !/^\d{1,3}$/.test(count) || Number(count) < 1 || Number(count) > 100;
  const startBad = !/^\d{1,4}$/.test(start);

  if (settings.isLoading) return <SkeletonBlocks rows={2} />;
  if (settings.error) return <ErrorBox error={settings.error} onRetry={() => void settings.refetch()} />;
  if (!restaurant) {
    return (
      <EmptyState title={t("commerce.tbNotRestaurant")} action={<Link className="btn" href="/app/products">{t("commerce.tbOpenSettings")}</Link>}>{t("commerce.tbNotRestaurantText")}</EmptyState>
    );
  }
  const submitOne = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) addOne.mutate(name.trim());
  };
  const active = rows.filter((r) => r.active);
  return (
    <>
      <div className={`panel card ${s.noPrint}`}>
        <form className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "flex-end" }} onSubmit={submitOne}>
          <label style={{ flex: 1, minWidth: 180 }}>
            <span>{t("commerce.tbName")}</span>
            <input dir="auto" maxLength={20} value={name} placeholder={t("commerce.tbNameHint")} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="submit" className="btn" disabled={addOne.isPending || !name.trim()}><Icon name="plus" size="s" />{t("commerce.tbAdd")}</button>
        </form>
        <form
          className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "flex-end", marginBlockStart: 12 }}
          onSubmit={(e) => { e.preventDefault(); if (!countBad && !startBad) addMany.mutate(); }}
        >
          <label style={{ width: 110 }}>
            <span>{t("commerce.tbCount")}</span>
            <input className="ltr" inputMode="numeric" value={count} aria-invalid={countBad} onChange={(e) => setCount(e.target.value)} />
          </label>
          <label style={{ width: 120 }}>
            <span>{t("commerce.tbPrefix")}</span>
            <input dir="auto" maxLength={12} value={prefix} onChange={(e) => setPrefix(e.target.value)} />
          </label>
          <label style={{ width: 110 }}>
            <span>{t("commerce.tbStart")}</span>
            <input className="ltr" inputMode="numeric" value={start} aria-invalid={startBad} onChange={(e) => setStart(e.target.value)} />
          </label>
          <button type="submit" className="btn ghost" disabled={addMany.isPending || countBad || startBad}>{t("commerce.tbAddMany")}</button>
        </form>
        {countBad && <span className="err" role="alert">{t("commerce.tbCountBad")}</span>}
        <p className="hint">{t("commerce.tbHint")}</p>
      </div>

      {list.isLoading ? (
        <SkeletonBlocks rows={3} />
      ) : list.error ? (
        <ErrorBox error={list.error} onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("commerce.tbEmpty")}>{t("commerce.tbEmptyText")}</EmptyState>
      ) : (
        <>
          <div className={`row ${s.noPrint}`} style={{ margin: "16px 0", gap: 8, flexWrap: "wrap", justifyContent: "space-between" }}>
            <span className="hint">{t("commerce.tbCountLine", { n: number(rows.length), active: number(active.length) })}</span>
            <button type="button" className="btn" disabled={active.length === 0} onClick={() => window.print()}><Icon name="doc" size="s" />{t("commerce.tbPrint")}</button>
          </div>
          <ul className={`${s.list} ${s.noPrint}`}>
            {rows.map((r) => (
              <TableRow key={r.id} row={r} link={tableLink(publicUrl, r.code)} busy={patch.isPending || remove.isPending}
                onRename={(n) => patch.mutate({ id: r.id, name: n })} onActive={(a) => patch.mutate({ id: r.id, active: a })}
                onDelete={() => { if (window.confirm(t("commerce.tbDeleteConfirm", { name: r.name }))) remove.mutate(r.id); }} />
            ))}
          </ul>
          <div className={s.sheet} data-print-area aria-hidden="true">
            {active.map((r) => (
              <div key={r.id} className={s.cell}>
                <b className={s.shop} dir="auto">{cardName}</b>
                <div className={s.qr}><QrPreview text={tableLink(publicUrl, r.code)} label={t("commerce.tbQrFor", { name: r.name })} /></div>
                <b className={s.scan}>{t("commerce.tbSheetLine1")}</b>
                <b className={s.scan} dir="auto">{t("commerce.tbSheetLine2")}</b>
                <span className={s.table} dir="auto">{r.name}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function TableRow({ row, link, busy, onRename, onActive, onDelete }: { row: VenueTable; link: string; busy: boolean; onRename: (n: string) => void; onActive: (a: boolean) => void; onDelete: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(row.name);
  useEffect(() => setName(row.name), [row.name]);
  const commit = () => {
    const v = name.trim();
    if (v && v !== row.name) onRename(v);
    else setName(row.name);
  };
  return (
    <li className={s.row} data-active={row.active}>
      <div className={s.thumb}><QrPreview text={link} label={t("commerce.tbQrFor", { name: row.name })} /></div>
      <div className={s.body}>
        <input dir="auto" maxLength={20} value={name} aria-label={t("commerce.tbRename", { name: row.name })} onChange={(e) => setName(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }} />
        <a className="hint ltr" href={link} target="_blank" rel="noopener noreferrer">{link}</a>
      </div>
      <label className="chkrow">
        <input type="checkbox" className="chk" checked={row.active} disabled={busy} onChange={(e) => onActive(e.target.checked)} />
        <span>{t("commerce.tbActive")}</span>
      </label>
      <button type="button" className="btn ghost sm" disabled={busy} aria-label={t("commerce.tbDelete", { name: row.name })} onClick={onDelete}><Icon name="trash" size="s" /></button>
    </li>
  );
}
