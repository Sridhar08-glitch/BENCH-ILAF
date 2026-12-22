"use client";

// The confirm dialogs of Network: report, block, remove a connection, delete a message. Each runs one call and says what happened.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { netApi } from "@/lib/network/api";
import { NETWORK_KEYS } from "@/lib/network/events";
import type { Person, ReportReason } from "@/lib/network/types";
import { Dialog, REASON_KEYS } from "./shared";
import s from "./network.module.css";

const REASONS = Object.keys(REASON_KEYS) as ReportReason[];

function Confirm({ title, text, confirm, danger, onClose, onConfirm }: { title: string; text: string; confirm: string; danger?: boolean; onClose: () => void; onConfirm: () => Promise<void> }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title={title} icon={danger ? "alert" : "check"} tone={danger ? "danger" : undefined} onClose={onClose}>
      <p>{text}</p>
      <div className={s.actions}>
        <button type="button" className={`${s.btn} ${s.ghost}`} data-autofocus onClick={onClose}>{t("common.cancel")}</button>
        <button type="button" className={`${s.btn} ${danger ? s.danger : ""}`} disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); onClose(); } finally { setBusy(false); } }}>{confirm}</button>
      </div>
    </Dialog>
  );
}

function useDone() {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["network", "connections"] });
    void qc.invalidateQueries({ queryKey: NETWORK_KEYS.conversations });
    void qc.invalidateQueries({ queryKey: NETWORK_KEYS.discover });
  };
  return { t, toast, refresh, fail: (e: unknown) => toast(apiErrorText(e, t)) };
}

export function BlockDialog({ person, onClose, onDone }: { person: Person; onClose: () => void; onDone?: () => void }) {
  const { t, toast, refresh, fail } = useDone();
  return (
    <Confirm
      title={t("network.blockTitle", { name: person.name })} text={t("network.blockText")} confirm={t("network.block")} danger onClose={onClose}
      onConfirm={async () => {
        try { await netApi.block(person.user_id); refresh(); toast(t("network.blockDone", { name: person.name })); onDone?.(); } catch (e) { fail(e); }
      }}
    />
  );
}

export function RemoveDialog({ person, connectionId, onClose, onDone }: { person: Person; connectionId: string; onClose: () => void; onDone?: () => void }) {
  const { t, toast, refresh, fail } = useDone();
  return (
    <Confirm
      title={t("network.removeTitle", { name: person.name })} text={t("network.removeText")} confirm={t("network.removeConn")} danger onClose={onClose}
      onConfirm={async () => {
        try { await netApi.remove(connectionId); refresh(); toast(t("network.removeDone")); onDone?.(); } catch (e) { fail(e); }
      }}
    />
  );
}

export function DeleteMessageDialog({ messageId, conversationId, onClose }: { messageId: number | string; conversationId: string; onClose: () => void }) {
  const { t, fail } = useDone();
  const qc = useQueryClient();
  return (
    <Confirm
      title={t("network.deleteTitle")} text={t("network.deleteText")} confirm={t("network.deleteMsg")} danger onClose={onClose}
      onConfirm={async () => {
        try {
          await netApi.deleteMessage(messageId);
          void qc.invalidateQueries({ queryKey: NETWORK_KEYS.thread(conversationId) });
          void qc.invalidateQueries({ queryKey: NETWORK_KEYS.conversations });
        } catch (e) { fail(e); }
      }}
    />
  );
}

export function ReportDialog({ person, messageId, onClose }: { person: Person; messageId?: number | string; onClose: () => void }) {
  const { t, toast, fail } = useDone();
  const [reason, setReason] = useState<ReportReason>("spam");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await netApi.report({ kind: messageId === undefined ? "profile" : "message", message_id: messageId, user_id: person.user_id, reason, note: note.trim() || undefined });
      toast(t("network.reportDone"));
      onClose();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={t("network.reportTitle", { name: person.name })} onClose={onClose}>
      <p>{t("network.reportText", { name: person.name })}</p>
      <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 6 }}>
        <legend className={s.field}>{t("network.reasonLabel")}</legend>
        {REASONS.map((r, i) => (
          <label key={r} style={{ display: "flex", gap: 10, alignItems: "center", minBlockSize: 44 }}>
            <input type="radio" name="report-reason" value={r} checked={reason === r} data-autofocus={i === 0 ? true : undefined} onChange={() => setReason(r)} />
            {t(REASON_KEYS[r])}
          </label>
        ))}
      </fieldset>
      <label className={s.field}>
        {t("network.reportNote")}
        <textarea rows={3} maxLength={500} dir="auto" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className={s.actions}>
        <button type="button" className={`${s.btn} ${s.ghost}`} onClick={onClose}>{t("common.cancel")}</button>
        <button type="button" className={s.btn} disabled={busy} onClick={() => void send()}>{t("network.reportSend")}</button>
      </div>
    </Dialog>
  );
}
