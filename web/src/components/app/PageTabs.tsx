"use client";

// A row of links that switch between the pages of one section (Network, Store): the page you are on is marked, a count can sit on a tab.
// Nothing is drawn with fewer than two tabs.
import Link from "next/link";
import { usePathname } from "next/navigation";
import s from "./PageTabs.module.css";

export interface PageTab {
  href: string;
  label: string;
  /** A small number on the tab (unread messages, pending requests); 0 or undefined shows nothing. */
  count?: number;
}

const on = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

export function PageTabs({ tabs, label }: { tabs: PageTab[]; label: string }) {
  const pathname = usePathname();
  if (tabs.length < 2) return null;
  return (
    <nav className={s.tabs} aria-label={label}>
      <div className="seg">
        {tabs.map((tab) => (
          <Link key={tab.href} href={tab.href} aria-current={on(pathname, tab.href) ? "page" : undefined}>
            {tab.label}
            {!!tab.count && tab.count > 0 && <span className={s.pip} aria-hidden="true">{tab.count > 99 ? "99+" : tab.count}</span>}
          </Link>
        ))}
      </div>
    </nav>
  );
}
