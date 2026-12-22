"use client";

// "Propose a partnership": pick one of your connections, write a title and a short message, choose what kind of idea it is.
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { Dialog, Photo } from "@/components/network/shared";
import n from "@/components/network/network.module.css";
import { apiErrorText, apiFieldText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { useConnections } from "@/lib/network/hooks";
import { partnershipsApi } from "@/lib/partnerships/api";
import { KIND_KEY } from "@/lib/partnerships/helpers";
import { PROPOSAL_KINDS, type ProposalKind } from "@/lib/partnerships/types";
import s from "@/components/events/events.module.css";

export function ProposeDialog({ toUserId, onClose }: { toUserId?: string; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const conns = useConnections("accepted");
  const people = (conns.data?.results ?? []).map((c) => c.person);
  const [who, setWho] = useState(toUserId ?? "");
  const [kind, setKind] = useState<ProposalKind>("partnership");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const send = useMutation({
    mutationFn: () => partnershipsApi.propose({ to_user_id: who, title: title.trim(), message: message.trim() || undefined, kind }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["partnerships"] });
      toast(t("network.ptSentOk", { name: people.find((p) => p.user_id === who)?.name ?? "" }));
      onClose();
    },
    onError: (e) => setError(apiFieldText(e, "kind", t) ?? apiErrorText(e, t)),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!who) return setError(t("network.ptErrWho"));
    if (!title.trim()) return setError(t("network.ptErrTitle"));
    setError("");
    send.mutate();
  }

  const picked = people.find((p) => p.user_id === who);
  return (
    <Dialog title={t("network.ptPropose")} onClose={onClose}>
      {conns.isLoading ? null : people.length === 0 ? (
        <>
          <p>{t("network.ptNoConn")}</p>
          <div className={s.foot}><button type="button" className="btn" data-autofocus onClick={onClose}>{t("common.close")}</button></div>
        </>
      ) : (
        <form onSubmit={submit} noValidate style={{ display: "grid", gap: 12 }}>
          <label className={s.field}>{t("network.ptWho")}
            <select data-autofocus value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">{t("network.ptPick")}</option>
              {people.map((p) => <option key={p.user_id} value={p.user_id}>{[p.name, p.company].filter(Boolean).join(" · ")}</option>)}
            </select>
          </label>
          {picked && (
            <span className={n.rq} style={{ border: 0, padding: 0 }}>
              <Photo name={picked.name} url={picked.photo_url} size={36} />
              <span className={n.rowtxt}><b dir="auto">{picked.name}</b><span dir="auto">{[picked.title, picked.company].filter(Boolean).join(" · ")}</span></span>
            </span>
          )}
          <label className={s.field}>{t("network.ptFKind")}
            <select value={kind} onChange={(e) => setKind(e.target.value as ProposalKind)}>
              {PROPOSAL_KINDS.map((k) => <option key={k} value={k}>{t(KIND_KEY[k])}</option>)}
            </select>
          </label>
          <label className={s.field}>{t("network.ptFTitle")}
            <input dir="auto" maxLength={120} value={title} placeholder={t("network.ptFTitleHint")} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className={s.field}>{t("network.ptFMessage")}
            <textarea dir="auto" rows={4} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />
          </label>
          {error && <p className={s.error} role="alert">{error}</p>}
          <div className={s.foot}>
            <button type="button" className="btn ghost" onClick={onClose}>{t("common.cancel")}</button>
            <button type="submit" className="btn" disabled={send.isPending}>{t("network.ptSend")}</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
