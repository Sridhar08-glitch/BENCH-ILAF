"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { ErrorBox, SkeletonBlocks } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n/client";

/** One invoice, rendered by the API in the account language. "Print" also saves it as a PDF from the browser's print window. */
export default function InvoicePage() {
  const { id } = useParams<{ id: string }>();
  const { current } = useWs();
  const { t } = useI18n();
  const frame = useRef<HTMLIFrameElement>(null);
  const doc = useQuery({ queryKey: ["invoice-doc", current.id, id], queryFn: () => api.invoiceDocument(current.id, id) });
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
        <Link className="btn ghost sm" href="/app/billing">{t("billing.invoiceBack")}</Link>
        <button type="button" className="btn" disabled={!doc.data} onClick={() => frame.current?.contentWindow?.print()}>{t("billing.invoicePrint")}</button>
      </div>
      {doc.isLoading ? <SkeletonBlocks rows={4} /> : doc.error ? <ErrorBox error={doc.error} onRetry={() => void doc.refetch()} /> : (
        <iframe
          ref={frame}
          title={t("billing.invoicePageTitle")}
          srcDoc={doc.data}
          sandbox="allow-same-origin allow-modals"
          style={{ width: "100%", minHeight: 720, border: "1px solid var(--line, #E8E9ED)", borderRadius: 12, background: "#fff" }}
        />
      )}
    </div>
  );
}
