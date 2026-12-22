"use client";

// The shop owner's extras on the Customers screen: labels, the loyalty points of one customer, and the "Message customers" dialog
// (an e-mail to customers who said yes to offers, plus a WhatsApp list to send one by one). Quick replies for the orders dialog are here too.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorBox, SkeletonBlocks, useToast } from "@/components/app/ui";
import { Dialog } from "@/components/ops/shared";
import { commerceApi, commerceKeys, type CustomerLoyalty, type QuickReply } from "@/lib/api-commerce";
import { LABEL_MAX, MAX_LABELS, MAX_QUICK_REPLIES, MESSAGE_MAX, QUICK_NAME_MAX, QUICK_TEXT_MAX, SUBJECT_MAX, broadcastLink, cleanLabel, labelProblem } from "@/lib/commerce/shop";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n";
import { tk } from "@/lib/i18n";

const LABEL_ERROR: Record<NonNullable<ReturnType<typeof labelProblem>>, MessageKey> = {
  empty: tk("commerce.labelEmpty"), long: tk("commerce.labelLong"), same: tk("commerce.labelSame"), many: tk("commerce.labelMany"),
};

/** The labels of one customer: chips with a remove button and a small box to add one. */
export function LabelsEditor({ wsId, phoneKey, labels }: { wsId: string; phoneKey: string; labels: string[] }) {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const done = () => void qc.invalidateQueries({ queryKey: ["customers", wsId] });
  const add = useMutation({
    mutationFn: (label: string) => commerceApi.addCustomerLabel(wsId, phoneKey, label),
    onSuccess: () => { setText(""); done(); },
    onError: (e) => setProblem(apiErrorText(e, t, "commerce.labelFailed")),
  });
  const remove = useMutation({
    mutationFn: (label: string) => commerceApi.removeCustomerLabel(wsId, phoneKey, label),
    onSuccess: done,
    onError: (e) => toast(apiErrorText(e, t, "commerce.labelFailed")),
  });
  function submit() {
    const p = labelProblem(text, labels);
    if (p) return setProblem(t(LABEL_ERROR[p]));
    setProblem("");
    add.mutate(cleanLabel(text));
  }
  return (
    <div data-labels>
      <b>{t("commerce.labelsTitle")}</b>
      <div className="row" style={{ gap: 6, flexWrap: "wrap", marginBlockStart: 6 }}>
        {labels.map((l) => (
          <span key={l} className="pill" dir="auto" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
            {l}
            <button type="button" className="btn ghost sm" aria-label={t("commerce.labelRemove", { label: l })} disabled={remove.isPending} onClick={() => remove.mutate(l)}>×</button>
          </span>
        ))}
        {labels.length === 0 && <span className="hint">{t("commerce.labelsNone")}</span>}
      </div>
      {labels.length < MAX_LABELS && (
        <div className="row" style={{ gap: 6, marginBlockStart: 6 }}>
          <input dir="auto" style={{ flex: 1, minWidth: 0 }} maxLength={LABEL_MAX} value={text} placeholder={t("commerce.labelPlaceholder")} aria-label={t("commerce.labelPlaceholder")}
            onChange={(e) => { setText(e.target.value); setProblem(""); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }} />
          <button type="button" className="btn ghost sm" disabled={add.isPending} onClick={submit}>{t("commerce.labelAdd")}</button>
        </div>
      )}
      {problem && <span className="err" role="alert">{problem}</span>}
    </div>
  );
}

/** "Erase this customer's data": the owner's answer to a customer's erasure request. A confirmation step inside the dialog (no browser pop-up). */
export function EraseCustomerBlock({ wsId, name, phone, email, onErased }: { wsId: string; name: string; phone: string; email: string; onErased: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const erase = useMutation({
    mutationFn: () => commerceApi.eraseContact(wsId, { phone: phone || undefined, email: email || undefined }),
    // Close the drawer first: refreshing while it is open would ask the server for the customer that was just erased (a 404).
    onSuccess: () => { toast(t("commerce.eraseDone")); onErased(); window.setTimeout(() => void qc.invalidateQueries({ queryKey: ["customers", wsId] }), 0); },
    onError: (e) => setError(apiErrorText(e, t, "commerce.eraseFailed")),
  });
  return (
    <div data-erase-customer>
      <b>{t("commerce.eraseTitle")}</b>
      <p className="hint">{t("commerce.eraseHint")}</p>
      {!asking ? (
        <button type="button" className="btn ghost sm" onClick={() => { setAsking(true); setError(""); }}>{t("commerce.eraseTitle")}</button>
      ) : (
        <div className="notice" role="alertdialog" aria-label={t("commerce.eraseTitle")} data-erase-confirm>
          <p dir="auto">{t("commerce.eraseConfirm", { name })}</p>
          {error && <span className="err" role="alert">{error}</span>}
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn danger sm" disabled={erase.isPending} onClick={() => { setError(""); erase.mutate(); }}>{t("commerce.eraseYes")}</button>
            <button type="button" className="btn ghost sm" disabled={erase.isPending} onClick={() => setAsking(false)}>{t("common.cancel")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

const REASON_NAME: Record<string, MessageKey> = {
  earn: tk("commerce.loyReasonEarn"), redeem: tk("commerce.loyReasonRedeem"), refund: tk("commerce.loyReasonRefund"), adjust: tk("commerce.loyReasonAdjust"),
};

/** The points of one customer for each card of the shop: balance, history and a manual plus or minus with a reason. */
export function LoyaltyBlock({ wsId, phoneKey, cards }: { wsId: string; phoneKey: string; cards: CustomerLoyalty[] }) {
  const { t, number, date } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [points, setPoints] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const adjust = useMutation({
    mutationFn: (v: { card_id: string; points: number; note: string }) => commerceApi.adjustPoints(wsId, phoneKey, v),
    onSuccess: () => { setOpen(null); setPoints(""); setNote(""); void qc.invalidateQueries({ queryKey: commerceKeys.customer(wsId, phoneKey) }); },
    onError: (e) => setError(apiErrorText(e, t, "commerce.loyAdjustFailed")),
  });
  if (cards.length === 0) return null;
  function submit(cardId: string) {
    const n = Number(points.replace(/[+\s]/g, ""));
    if (!Number.isInteger(n) || n === 0) return setError(t("commerce.loyAdjustBad"));
    if (!note.trim()) return setError(t("commerce.loyAdjustNote"));
    setError("");
    adjust.mutate({ card_id: cardId, points: n, note: note.trim() });
  }
  return (
    <div data-loyalty>
      <b>{t("commerce.loyCustomer")}</b>
      {cards.map((c) => (
        <div key={c.card_id} style={{ marginBlockStart: 6 }}>
          <div className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <span dir="auto">{c.card_name}{!c.enabled && <span className="hint"> · {t("commerce.loyOff")}</span>}</span>
            <b data-loyalty-balance>{t("commerce.loyBalance", { points: number(c.balance) })}</b>
            <button type="button" className="btn ghost sm" onClick={() => { setOpen(open === c.card_id ? null : c.card_id); setError(""); }}>{t("commerce.loyAdjust")}</button>
          </div>
          {open === c.card_id && (
            <div className="row" style={{ gap: 6, flexWrap: "wrap", marginBlockStart: 6 }}>
              <input className="ltr" inputMode="numeric" style={{ inlineSize: 90 }} value={points} placeholder="+50 / -20" aria-label={t("commerce.loyAdjustPoints")} onChange={(e) => setPoints(e.target.value)} />
              <input dir="auto" style={{ flex: 1, minWidth: 140 }} maxLength={120} value={note} placeholder={t("commerce.loyAdjustReason")} aria-label={t("commerce.loyAdjustReason")} onChange={(e) => setNote(e.target.value)} />
              <button type="button" className="btn sm" disabled={adjust.isPending} onClick={() => submit(c.card_id)}>{t("commerce.loyAdjustSave")}</button>
            </div>
          )}
          {open === c.card_id && error && <span className="err" role="alert">{error}</span>}
          {c.history.map((h) => (
            <div key={h.id} className="row hint" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", overflowWrap: "anywhere" }} data-loyalty-line>
              <span dir="auto">{date(h.created_at, { day: "numeric", month: "short", year: "numeric" })} · {t(REASON_NAME[h.reason] ?? REASON_NAME.adjust)}{h.order_number ? ` · ${h.order_number}` : ""}{h.note && h.reason === "adjust" ? ` · ${h.note}` : ""}{h.by ? ` · ${h.by}` : ""}</span>
              <span style={{ fontVariantNumeric: "tabular-nums" }}>{h.points > 0 ? "+" : "−"}{number(Math.abs(h.points))}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** "Message customers": who would get it, the e-mail form, and the WhatsApp list with a prefilled link per customer. */
export function MessageDialog({ wsId, labels, initialLabel, onClose }: { wsId: string; labels: string[]; initialLabel: string; onClose: () => void }) {
  const { t, number } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [label, setLabel] = useState(initialLabel);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState<number | null>(null);
  const info = useQuery({ queryKey: commerceKeys.broadcast(wsId, label), queryFn: () => commerceApi.broadcastInfo(wsId, label) });
  const send = useMutation({
    mutationFn: () => commerceApi.sendBroadcast(wsId, { subject: subject.trim(), message: message.trim(), label: label || undefined }),
    onSuccess: (r) => { setSent(r.recipients); void qc.invalidateQueries({ queryKey: ["broadcast", wsId] }); },
    onError: (e) => setError(apiErrorText(e, t, "commerce.msgFailed")),
  });
  const d = info.data;
  const ok = subject.trim() !== "" && message.trim() !== "" && message.length <= MESSAGE_MAX && !!d && d.emails > 0 && d.emails <= d.max_recipients;
  return (
    <Dialog title={t("commerce.msgTitle")} onClose={onClose} wide footer={<button type="button" className="btn" onClick={onClose}>{t("common.close")}</button>}>
      <div className="pane">
        <p className="hint">{t("commerce.msgSub")}</p>
        <label>
          <span>{t("commerce.msgAudience")}</span>
          <select value={label} onChange={(e) => { setLabel(e.target.value); setSent(null); }}>
            <option value="">{t("commerce.msgAllOffers")}</option>
            {labels.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </label>
        {info.isLoading ? <SkeletonBlocks rows={1} /> : info.error || !d ? <ErrorBox error={info.error} onRetry={() => void info.refetch()} /> : (
          <p className="hint" data-msg-counts>{t("commerce.msgCounts", { customers: number(d.customers), emails: number(d.emails) })}</p>
        )}
        {sent !== null ? (
          <div className="notice" role="status" data-msg-sent>{t("commerce.msgSent", { n: number(sent) })}</div>
        ) : (
          <>
            <label>
              <span>{t("commerce.msgSubject")}</span>
              <input dir="auto" maxLength={SUBJECT_MAX} value={subject} onChange={(e) => setSubject(e.target.value)} />
            </label>
            <label>
              <span>{t("commerce.msgText")}</span>
              <textarea dir="auto" rows={4} maxLength={MESSAGE_MAX} value={message} onChange={(e) => setMessage(e.target.value)} />
              <span className="hint">{t("commerce.msgTextHint", { n: number(message.length), max: number(MESSAGE_MAX), name: "{name}" })}</span>
            </label>
            {error && <span className="err" role="alert">{error}</span>}
            <div className="row">
              <button type="button" className="btn" disabled={!ok || send.isPending} onClick={() => { setError(""); send.mutate(); }}>{t("commerce.msgSend")}</button>
            </div>
            <p className="hint">{t("commerce.msgLimits")}</p>
          </>
        )}
        {d && d.whatsapp.length > 0 && (
          <div data-msg-whatsapp>
            <b>{t("commerce.msgWhatsapp")}</b>
            <p className="hint">{t("commerce.msgWhatsappHint")}</p>
            {d.whatsapp.map((w) => {
              const link = broadcastLink(w.phone, message.trim() || subject.trim(), w.name);
              return (
                <div key={w.phone} className="row" style={{ justifyContent: "space-between", gap: 8, padding: "4px 0", flexWrap: "wrap" }}>
                  <span dir="auto"><b>{w.name}</b> <span className="ltr hint">{w.phone}</span></span>
                  {link && message.trim() ? <a className="btn ghost sm" href={link} target="_blank" rel="noopener noreferrer">{t("commerce.msgWhatsappOpen")}</a> : <button type="button" className="btn ghost sm" disabled>{t("commerce.msgWhatsappOpen")}</button>}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** The owner's saved replies: add, edit and delete. {name} {number} {total} are filled in on each order. */
export function QuickRepliesDialog({ wsId, onClose }: { wsId: string; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: commerceKeys.quickReplies(wsId), queryFn: () => commerceApi.quickReplies(wsId) });
  const [editing, setEditing] = useState<QuickReply | null>(null);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const list = q.data ?? [];
  const reset = () => { setEditing(null); setName(""); setText(""); setError(""); };
  const save = useMutation({
    mutationFn: () => (editing ? commerceApi.updateQuickReply(wsId, editing.id, { name: name.trim(), text: text.trim() }) : commerceApi.createQuickReply(wsId, { name: name.trim(), text: text.trim() })),
    onSuccess: () => { reset(); void qc.invalidateQueries({ queryKey: commerceKeys.quickReplies(wsId) }); },
    onError: (e) => setError(apiErrorText(e, t, "commerce.qrFailed")),
  });
  const remove = useMutation({
    mutationFn: (id: string) => commerceApi.deleteQuickReply(wsId, id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: commerceKeys.quickReplies(wsId) }),
    onError: (e) => toast(apiErrorText(e, t, "commerce.qrFailed")),
  });
  return (
    <Dialog title={t("commerce.qrTitle")} onClose={onClose} wide footer={<button type="button" className="btn" onClick={onClose}>{t("common.close")}</button>}>
      <div className="pane">
        <p className="hint">{t("commerce.qrSub")}</p>
        {q.isLoading ? <SkeletonBlocks rows={2} /> : q.error ? <ErrorBox error={q.error} onRetry={() => void q.refetch()} /> : (
          list.map((r) => (
            <div key={r.id} className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", overflowWrap: "anywhere" }} data-quick-reply>
              <span dir="auto"><b>{r.name}</b><span className="hint"> · {r.text}</span></span>
              <span className="row" style={{ gap: 6 }}>
                <button type="button" className="btn ghost sm" onClick={() => { setEditing(r); setName(r.name); setText(r.text); setError(""); }}>{t("common.edit")}</button>
                <button type="button" className="btn ghost sm" disabled={remove.isPending} onClick={() => remove.mutate(r.id)}>{t("common.delete")}</button>
              </span>
            </div>
          ))
        )}
        {(editing || list.length < MAX_QUICK_REPLIES) && (
          <form onSubmit={(e) => { e.preventDefault(); setError(""); save.mutate(); }} className="pane">
            <label>
              <span>{t("commerce.qrName")}</span>
              <input dir="auto" maxLength={QUICK_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              <span>{t("commerce.qrText")}</span>
              <textarea dir="auto" rows={3} maxLength={QUICK_TEXT_MAX} value={text} onChange={(e) => setText(e.target.value)} />
              <span className="hint">{t("commerce.qrHint", { name: "{name}", number: "{number}", total: "{total}" })}</span>
            </label>
            {error && <span className="err" role="alert">{error}</span>}
            <div className="row" style={{ gap: 8 }}>
              <button type="submit" className="btn" disabled={save.isPending || !name.trim() || !text.trim()}>{editing ? t("commerce.storeSave") : t("commerce.qrAdd")}</button>
              {editing && <button type="button" className="btn ghost" onClick={reset}>{t("common.cancel")}</button>}
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}
