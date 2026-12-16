"use client";

// Settings panels of Network: who can reach me and the blocked people (Privacy), and the company switch (Company).
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Switch } from "@/components/app/Switch";
import { ErrorBox, SkeletonBlocks, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import crm from "@/components/crm/crm.module.css";
import { Icon } from "@/components/Icon";
import { keys, useWorkspaceDetail } from "@/lib/hooks";
import { useFlags } from "@/lib/flags";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { netApi } from "@/lib/network/api";
import { useBlocks, useNetworkSettings } from "@/lib/network/hooks";
import type { NetworkSettings } from "@/lib/network/types";
import { Photo } from "./shared";
import s from "./network.module.css";

/** Privacy: who can message me, who can send requests, and the people I blocked. Hidden while Network is switched off. */
export function NetworkPrivacyPanel() {
  const { t } = useI18n();
  const { current } = useWs();
  const on = useFlags(current.id).network;
  const qc = useQueryClient();
  const toast = useToast();
  const settings = useNetworkSettings();
  const blocks = useBlocks();
  const save = useMutation({
    mutationFn: (b: Partial<NetworkSettings>) => netApi.saveSettings(b),
    onSuccess: (d) => { qc.setQueryData(["network", "settings"], d); toast(t("common.saved")); },
    onError: (e) => toast(apiErrorText(e, t, "settings.saveFailed")),
  });
  const unblock = useMutation({
    mutationFn: (p: { user_id: string; name: string }) => netApi.unblock(p.user_id).then(() => p),
    onSuccess: (p) => { void qc.invalidateQueries({ queryKey: ["network", "blocks"] }); toast(t("network.unblocked", { name: p.name })); },
    onError: (e) => toast(apiErrorText(e, t)),
  });
  if (!on) return null;
  const d = settings.data;
  return (
    <div className="panel card">
      <div className="head"><h2><span className="chip"><Icon name="users" size="s" /></span>{t("network.privTitle")}</h2></div>
      <p className="hint">{t("network.privSub")}</p>
      {settings.isLoading ? <SkeletonBlocks rows={2} /> : settings.error ? <ErrorBox error={settings.error} onRetry={() => void settings.refetch()} /> : d && (
        <div className={s.panel}>
          <label className={s.field}>
            {t("network.whoMessage")}
            <select value={d.network_messages} disabled onChange={() => undefined}>
              <option value="connections">{t("network.whoMessageOnly")}</option>
            </select>
          </label>
          <label className={s.field}>
            {t("network.whoRequests")}
            <select value={d.network_requests} disabled={save.isPending} onChange={(e) => save.mutate({ network_requests: e.target.value as NetworkSettings["network_requests"] })}>
              <option value="everyone">{t("network.reqEveryone")}</option>
              <option value="nobody">{t("network.reqNobody")}</option>
            </select>
          </label>
        </div>
      )}
      <h3 style={{ marginBlockStart: 14, fontSize: 14 }}>{t("network.blockedTitle")}</h3>
      {blocks.isLoading ? <SkeletonBlocks rows={1} /> : blocks.error ? <ErrorBox error={blocks.error} onRetry={() => void blocks.refetch()} /> : (blocks.data?.results.length ?? 0) === 0 ? (
        <p className="hint">{t("network.blockedNone")}</p>
      ) : (
        <div>
          {blocks.data?.results.map((b) => (
            <div key={b.user_id} className={s.blockrow}>
              <Photo name={b.name} url={b.photo_url} size={40} />
              <span className={s.rowtxt}><b dir="auto">{b.name}</b></span>
              <button type="button" className={`${s.btn} ${s.ghost} ${s.sm}`} disabled={unblock.isPending} onClick={() => unblock.mutate({ user_id: b.user_id, name: b.name })}>{t("network.unblock")}</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Company settings: employees may appear in Discover (owner and admin of a company only; hidden while Network is off). */
export function CompanyDiscoverPanel() {
  const { t } = useI18n();
  const { current } = useWs();
  const on = useFlags(current.id).network;
  const qc = useQueryClient();
  const toast = useToast();
  const detail = useWorkspaceDetail(current.id);
  const save = useMutation({
    mutationFn: (v: boolean) => netApi.setCompanyDiscover(current.id, v),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: keys.workspace(current.id) }); toast(t("common.saved")); },
    onError: (e) => toast(apiErrorText(e, t, "settings.saveFailed")),
  });
  if (!on) return null;
  return (
    <div className="panel card">
      <div className="head"><h2><span className="chip"><Icon name="globe" size="s" /></span>{t("network.companyTitle")}</h2></div>
      <p className="hint">{t("network.companySub")}</p>
      {detail.isLoading ? <SkeletonBlocks rows={1} /> : detail.error ? <ErrorBox error={detail.error} onRetry={() => void detail.refetch()} /> : (
        <div className={crm.switchRow}>
          <div><b>{t("network.companySwitch")}</b><span className="hint">{t("network.companyHint")}</span></div>
          <Switch label={t("network.companySwitch")} checked={!!detail.data?.network_discover} disabled={save.isPending} onChange={(v) => save.mutate(v)} />
        </div>
      )}
    </div>
  );
}
