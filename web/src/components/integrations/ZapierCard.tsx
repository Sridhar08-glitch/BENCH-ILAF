"use client";

import Link from "next/link";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/app/ui";
import { PUBLIC_API_URL } from "@/lib/dev/examples";
import { tk, type MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import { copyText } from "@/lib/tools/clipboard";

const TRIGGERS: MessageKey[] = [tk("dev.zap.tNewLead"), tk("dev.zap.tNewOrder"), tk("dev.zap.tStatus"), tk("dev.zap.tRegistration")];
const ACTIONS: MessageKey[] = [tk("dev.zap.aCreateLead"), tk("dev.zap.aOrderStatus"), tk("dev.zap.aFind")];

/** The ready-made Zapier app: what it does and how to connect it with an API key. */
export function ZapierCard() {
  const { t } = useI18n();
  const toast = useToast();
  return (
    <div className="panel card" data-guide="integrations-zapier">
      <div className="head"><h2><span className="chip accent"><Icon name="share" size="s" /></span>{t("dev.zap.title")}</h2></div>
      <p className="hint">{t("dev.zap.intro")}</p>
      <ol style={{ margin: 0, paddingInlineStart: 20, display: "flex", flexDirection: "column", gap: 8 }}>
        <li>{t("dev.zap.step1")} <Link href="/app/settings/developers">{t("dev.zap.openDevelopers")}</Link></li>
        <li>{t("dev.zap.step2")}</li>
        <li>{t("dev.zap.step3")}</li>
      </ol>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBlockStart: 12 }}>
        <b style={{ fontSize: 12, color: "var(--mute)" }}>{t("dev.zap.baseUrl")}</b>
        <code className="ltr" style={{ overflowWrap: "anywhere" }}>{PUBLIC_API_URL}</code>
        <button type="button" className="btn sm" onClick={async () => toast((await copyText(PUBLIC_API_URL)) ? t("common.copied") : t("settings.copyFailed"))}>{t("common.copy")}</button>
      </div>
      <div className="g2" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", marginBlockStart: 12 }}>
        <div>
          <b>{t("dev.zap.triggers")}</b>
          <ul style={{ margin: "4px 0 0", paddingInlineStart: 20 }}>{TRIGGERS.map((k) => <li key={k}>{t(k)}</li>)}</ul>
        </div>
        <div>
          <b>{t("dev.zap.actions")}</b>
          <ul style={{ margin: "4px 0 0", paddingInlineStart: 20 }}>{ACTIONS.map((k) => <li key={k}>{t(k)}</li>)}</ul>
        </div>
      </div>
      <p className="hint">{t("dev.zap.perms")}</p>
      <div className="row"><a className="btn ghost sm" href="/developers#zapier" target="_blank" rel="noreferrer">{t("dev.zap.docs")}</a></div>
    </div>
  );
}
