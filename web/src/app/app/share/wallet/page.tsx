"use client";

// The wallet pass section of Share: add the card to the phone's wallet (Google Wallet where the server offers it).
// A pass preview tilts with the pointer so the owner sees what the pass looks like.
import { Suspense } from "react";
import { ToolCardPage, companyLogo, toolColours } from "@/components/app/ToolCard";
import { SkeletonBlocks } from "@/components/app/ui";
import { WalletButton } from "@/components/app/WalletButton";
import { WalletPassPreview } from "@/components/app/WalletPassPreview";
import { API_PUBLIC_URL } from "@/lib/config";
import { useI18n } from "@/lib/i18n/client";

export default function WalletSharePage() {
  const { t } = useI18n();
  return (
    <Suspense fallback={<SkeletonBlocks rows={3} />}>
      <ToolCardPage title={t("tools.walletTitle")} sub={t("tools.walletSub")}>
        {(card, ws, picker) => (
          <>
            {picker}
            <div className="panel card">
              <WalletPassPreview
                pass={{
                  name: card.name, title: card.title, company: card.company, photoUrl: card.photo_url, logoUrl: companyLogo(ws),
                  qrUrl: `${API_PUBLIC_URL}/public/cards/${encodeURIComponent(card.public_code)}/qr.png?size=200`,
                  colours: toolColours(card, ws).card,
                }}
              />
              {card.status !== "published" && <p className="hint">{t("tools.walletHint")}</p>}
              <WalletButton cardId={card.id} published={card.status === "published"} />
            </div>
          </>
        )}
      </ToolCardPage>
    </Suspense>
  );
}
