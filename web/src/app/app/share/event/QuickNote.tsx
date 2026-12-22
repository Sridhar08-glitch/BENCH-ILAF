"use client";

// The "I met someone" form: saves a note on the phone at once and lets the notes queue send it.
import { FloatField } from "@/components/ui/FloatField";
import { useState } from "react";
import { useToast } from "@/components/app/ui";
import { useI18n } from "@/lib/i18n/client";
import type { EventTag } from "@/lib/event/notes";
import type { AddInput, AddResult } from "@/lib/event/use-notes";
import { MetPlace, NO_MET, type MetValue } from "@/components/scan/MetPlace";
import { ScanCapture } from "@/components/scan/ScanCapture";
import type { ParsedCard } from "@/lib/scan/parse";
import styles from "./event.module.css";

export interface QuickNoteProps {
  cardId: string | null;
  add: (input: AddInput) => AddResult;
  eventName: string;
  setEventName: (v: string) => void;
  /** Called after a note is saved (the Meet mode sheet closes itself). */
  onSaved?: () => void;
  /** Show the event name field (the page does; the Meet mode sheet only shows it when it is empty). */
  showEvent?: boolean;
}

const EMPTY = { name: "", company: "", email: "", phone: "", note: "" };

export function QuickNote({ cardId, add, eventName, setEventName, onSaved, showEvent = true }: QuickNoteProps) {
  const { t } = useI18n();
  const toast = useToast();
  const [f, setF] = useState(EMPTY);
  const [tag, setTag] = useState<EventTag>("");
  const [problem, setProblem] = useState("");
  const [met, setMet] = useState<MetValue>(NO_MET);
  const [scanned, setScanned] = useState(false);
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((s) => ({ ...s, [k]: e.target.value }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = add({
      ...f, tag, cardId, source: scanned ? "scanned_card" : "event", metPlace: met.place, metLat: met.pos?.lat ?? null, metLng: met.pos?.lng ?? null,
    });
    if (!r.ok) {
      setProblem(r.problem === "empty" ? t("growth.eventEmpty") : r.problem === "bad_email" ? t("growth.eventBadEmail") : t("growth.eventDuplicate"));
      return;
    }
    setProblem("");
    setF(EMPTY);
    setScanned(false);
    // The place is kept like the tag: most people in a row are met in the same hall. The position is not (it is taken again on purpose).
    setMet((m) => ({ ...m, pos: null }));
    // The tag is kept: at a stand most people get the same one in a row.
    toast(r.queued ? t("growth.eventSavedOffline") : t("growth.eventSaved"));
    onSaved?.();
  }

  const tags: { k: EventTag; label: string; cls: string }[] = [
    { k: "hot", label: t("growth.eventTagHot"), cls: styles.tagHot },
    { k: "warm", label: t("growth.eventTagWarm"), cls: styles.tagWarm },
    { k: "follow_up", label: t("growth.eventTagFollow"), cls: styles.tagFollow },
  ];

  function fromScan(p: ParsedCard) {
    const extra = [p.title, p.websites[0]].filter(Boolean).join(" - ");
    setF((s) => ({
      name: p.name || s.name, company: p.company || s.company, email: p.emails[0] ?? s.email, phone: p.phones[0]?.value ?? s.phone,
      note: s.note || extra,
    }));
    setScanned(true);
    setProblem("");
  }

  return (
    <form onSubmit={submit} style={{ display: "grid", gap: 12 }} noValidate>
      <ScanCapture onParsed={fromScan} />
      {scanned && <span className="hint" role="status">{t("tools.scanFilled")}</span>}
      <FloatField label={t("growth.eventName")}>
        <input value={f.name} onChange={set("name")} dir="auto" autoComplete="off" />
      </FloatField>
      <FloatField label={t("growth.eventCompany")}>
        <input value={f.company} onChange={set("company")} dir="auto" autoComplete="off" />
      </FloatField>
      <div className="two">
        <FloatField label={t("growth.eventEmail")}>
          <input type="email" inputMode="email" value={f.email} onChange={set("email")} dir="ltr" autoComplete="off" />
        </FloatField>
        <FloatField label={t("growth.eventPhone")}>
          <input type="tel" inputMode="tel" value={f.phone} onChange={set("phone")} dir="ltr" autoComplete="off" />
        </FloatField>
      </div>
      <FloatField label={t("growth.eventNote")}>
        <textarea rows={3} value={f.note} onChange={set("note")} dir="auto" />
      </FloatField>
      <div>
        <div className="hint" style={{ fontWeight: 700, marginBlockEnd: 6 }}>{t("growth.eventTag")}</div>
        <div className={styles.tags} role="group" aria-label={t("growth.eventTag")}>
          {tags.map((x) => (
            <button key={x.k} type="button" className={`${styles.tag} ${x.cls}`} aria-pressed={tag === x.k} onClick={() => setTag(tag === x.k ? "" : x.k)}>{x.label}</button>
          ))}
        </div>
      </div>
      <MetPlace value={met} onChange={setMet} />
      {(showEvent || !eventName) && (
        <label>
          {t("growth.eventEventName")}
          <input value={eventName} onChange={(e) => setEventName(e.target.value)} dir="auto" maxLength={120} autoComplete="off" />
          <span className="hint">{t("growth.eventEventHint")}</span>
        </label>
      )}
      {problem && <span className="err" role="alert">{problem}</span>}
      <button type="submit" className="btn">{t("growth.eventSave")}</button>
    </form>
  );
}
