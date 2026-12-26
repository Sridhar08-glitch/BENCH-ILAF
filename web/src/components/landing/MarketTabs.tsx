// Two tabs (marketplace and business directory) over two panes the server already drew. The tabs are radio buttons and labels,
// so they switch with no script at all; arrow keys move between them like any radio group.
import type { ReactNode } from "react";
import s from "./sections.module.css";

export function MarketTabs({ label, tabs, panes }: { label: string; tabs: [string, string]; panes: [ReactNode, ReactNode] }) {
  return (
    <div className={s.mkRoot} role="group" aria-label={label}>
      <input className={`${s.mkRadio} ${s.mkR0}`} type="radio" name="home-mk" id="home-mk-0" defaultChecked />
      <input className={`${s.mkRadio} ${s.mkR1}`} type="radio" name="home-mk" id="home-mk-1" />
      <div className={s.mkTabs}>
        <label htmlFor="home-mk-0" className={s.mkT0}>{tabs[0]}</label>
        <label htmlFor="home-mk-1" className={s.mkT1}>{tabs[1]}</label>
      </div>
      <div className={`${s.mkPane} ${s.mkP0}`}>{panes[0]}</div>
      <div className={`${s.mkPane} ${s.mkP1}`}>{panes[1]}</div>
    </div>
  );
}
