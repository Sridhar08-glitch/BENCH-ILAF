"use client";

// The receipt of one order, for the owner: opens from the order, prints on one page, in the owner's language.
import { useMemo } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ErrorBox, PageHead, SkeletonBlocks } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { Receipt } from "@/components/commerce/Receipt";
import receiptStyle from "@/components/commerce/receipt.module.css";
import { EmptyState } from "@/components/guide/EmptyState";
import { commerceApi, commerceKeys } from "@/lib/api-commerce";
import { fromOrder } from "@/lib/commerce/receipt";
import { useI18n } from "@/lib/i18n/client";

export default function OrderReceiptPage() {
  const { current } = useWs();
  const { t } = useI18n();
  const params = useParams<{ number: string }>();
  const number = decodeURIComponent(String(params.number ?? ""));
  const query = useMemo(() => new URLSearchParams({ q: number, page_size: "5" }).toString(), [number]);
  const found = useQuery({ queryKey: commerceKeys.orders(current.id, query), queryFn: () => commerceApi.orders(current.id, query) });
  const order = found.data?.results.find((o) => o.number === number) ?? null;
  return (
    <div className="view">
      <PageHead title={t("commerce.receiptTitle")} sub={t("commerce.orderNumber", { number })} />
      {found.isLoading ? (
        <SkeletonBlocks rows={4} />
      ) : found.error ? (
        <ErrorBox error={found.error} onRetry={() => void found.refetch()} />
      ) : !order ? (
        <EmptyState title={t("commerce.receiptNotFound")}>{t("commerce.receiptNotFoundText")}</EmptyState>
      ) : (
        <>
          <div className={receiptStyle.bar}>
            <Link className="btn ghost" href={`/app/orders?order=${order.id}`}>{t("commerce.receiptBack")}</Link>
            <button type="button" className="btn" onClick={() => window.print()}>{t("commerce.receiptPrint")}</button>
          </div>
          <Receipt r={fromOrder(order)} />
        </>
      )}
    </div>
  );
}
