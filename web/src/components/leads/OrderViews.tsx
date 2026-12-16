"use client";

// Order pieces of the redesigned Orders screen: the status pipeline (counts that also filter the list), the small progress
// dots on every order, and the vertical status timeline in the order dialog.
import { useI18n } from "@/lib/i18n/client";
import type { OrderStatus } from "@/lib/api-commerce";
import { ORDER_STATUS_NAME } from "@/lib/commerce/names";
import { ORDER_FLOW, stepStates } from "@/lib/leads/view";
import { TONE, type Tone } from "./StatStrip";
import s from "./leads.module.css";

export const ORDER_TONE: Record<OrderStatus, Tone> = { new: "orange", confirmed: "blue", ready: "blue", delivered: "green", cancelled: "red" };

export interface PipeNode {
  key: string;
  label: string;
  count: number;
  pressed: boolean;
  onClick: () => void;
}

/** The orders by status as a glowing track: tap a status to show only those orders, tap again to show all. */
export function Pipeline({ nodes, label }: { nodes: PipeNode[]; label: string }) {
  const { number } = useI18n();
  return (
    <section className={`panel ${s.pipe}`} aria-label={label}>
      <div className={s.track}>
        <div className={s.line} aria-hidden="true"><i /><b /></div>
        {nodes.map((n, i) => (
          <button key={n.key} type="button" className={`${s.node} ${TONE[ORDER_TONE[n.key as OrderStatus]]}`} aria-pressed={n.pressed} onClick={n.onClick}>
            <span className={s.bubble} style={{ ["--d" as string]: `${i * 0.1}s` }}>{number(n.count)}</span>
            <b>{n.label}</b>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Four little bars: the steps an order has done, the one it is at, and the rest. Red when cancelled. */
export function OrderDots({ status }: { status: OrderStatus }) {
  const { t } = useI18n();
  return (
    <span className={s.dots} role="img" aria-label={t(ORDER_STATUS_NAME[status])}>
      {stepStates(status).map((st, i) => <i key={i} className={s[st]} />)}
    </span>
  );
}

/** The order's path in the dialog: done steps in green, the current one pulsing, the rest dimmed. A cancelled order ends in a red step. */
export function OrderTimeline({ status }: { status: OrderStatus }) {
  const { t } = useI18n();
  const states = stepStates(status);
  return (
    <ol className={s.vsteps} style={{ listStyle: "none", margin: 0, padding: 0 }} aria-label={t("commerce.stepsAria")}>
      {ORDER_FLOW.map((k, i) => (
        <li key={k} className={`${s.vstep} ${s[states[i]]}`} aria-current={states[i] === "now" ? "step" : undefined}>
          <i aria-hidden="true" />
          <span>{t(ORDER_STATUS_NAME[k])}</span>
        </li>
      ))}
      {status === "cancelled" && (
        <li className={`${s.vstep} ${s.now}`} style={{ color: "var(--danger)" }} aria-current="step">
          <i aria-hidden="true" style={{ background: "var(--danger)" }} />
          <span>{t(ORDER_STATUS_NAME.cancelled)}</span>
        </li>
      )}
    </ol>
  );
}
