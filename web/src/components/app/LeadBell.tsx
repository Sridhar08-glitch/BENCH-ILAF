"use client";

// The bell in the top bar: how many new contacts the person has not looked at yet, and the latest few.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { useWs } from "./WorkspaceContext";
import { useI18n } from "@/lib/i18n/client";
import { useFlags } from "@/lib/flags";
import { BELL_POLL_MS, bellApi, bellBadge, bellInterval, bellItemKey, bellKey, bellTotal, noticeApi, onContactsPage, partnershipNotices, type BellData, type BellItem } from "@/lib/leadBell";
import s from "./LeadBell.module.css";

export function LeadBell() {
  const { t, number, relative } = useI18n();
  const { current, closed, suspended, closingDue } = useWs();
  const pathname = usePathname();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  // The list as it was when the person opened it: the server forgets it as soon as it is marked seen.
  const [shown, setShown] = useState<BellItem[]>([]);
  const [shownCounts, setShownCounts] = useState({ orders: 0, bookings: 0 });
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // A closed or suspended company has no contacts to show, so nothing is asked.
  const active = !closed && !suspended && !closingDue;

  const query = useQuery({
    queryKey: bellKey(current.id),
    queryFn: () => bellApi.get(current.id),
    enabled: active,
    retry: false,
    staleTime: BELL_POLL_MS / 2,
    refetchOnWindowFocus: true,
    refetchInterval: () => bellInterval(active, typeof document !== "undefined" && document.hidden),
  });
  const data = query.isError ? undefined : query.data;
  // Partnership proposals arrive as in-app notices; they are only asked for while Network is on (the answer is 404 otherwise).
  const networkOn = useFlags(current.id).network === true;
  const notices = useQuery({
    queryKey: ["partnership-notices"],
    queryFn: noticeApi.inbox,
    enabled: active && networkOn,
    retry: false,
    staleTime: BELL_POLL_MS / 2,
    refetchOnWindowFocus: true,
    refetchInterval: () => bellInterval(active && networkOn, typeof document !== "undefined" && document.hidden),
  });
  const pending = notices.isError ? [] : partnershipNotices(notices.data?.results);
  const [shownNotices, setShownNotices] = useState<ReturnType<typeof partnershipNotices>>([]);
  const unread = bellTotal(data) + pending.length;
  const badge = bellBadge(unread);

  const seen = useMutation({
    mutationFn: () => bellApi.seen(current.id),
    onSuccess: () => qc.setQueryData<BellData>(bellKey(current.id), { unread: 0, latest: [], orders: 0, bookings: 0 }),
  });
  const markSeen = seen.mutate;
  const noticesRead = useMutation({
    mutationFn: noticeApi.read,
    onSuccess: () => qc.setQueryData(["partnership-notices"], (d: { unread: number; results: { read: boolean }[] } | undefined) => (d ? { ...d, unread: 0, results: d.results.map((r) => ({ ...r, read: true })) } : d)),
  });

  useEffect(() => {
    setOpen(false);
  }, [pathname, current.id]);

  // Being on the Contacts page is looking at the contacts.
  const onContacts = onContactsPage(pathname);
  useEffect(() => {
    if (active && onContacts && (data?.unread ?? 0) > 0) markSeen();
  }, [active, onContacts, data?.unread, markSeen]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => wrap.current && !wrap.current.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  if (!active) return null;

  function toggle() {
    if (!open) {
      setShown(data?.latest ?? []);
      setShownCounts({ orders: data?.orders ?? 0, bookings: data?.bookings ?? 0 });
      setShownNotices(pending);
      if (bellTotal(data) > 0) markSeen();
      if (pending.length > 0) noticesRead.mutate();
    }
    setOpen((o) => !o);
  }

  const label = badge ? (pending.length > 0 ? t("network.ptBellLabel", { n: unread }) : t("shell.bell.labelCount", { n: unread })) : t("shell.bell.label");
  return (
    <div className={s.wrap} ref={wrap}>
      <button ref={button} type="button" className={`btn ghost sm ${s.btn}`} aria-haspopup="dialog" aria-expanded={open} aria-label={label} onClick={toggle}>
        <Icon name="bell" size="s" />
        {badge && <span className={s.badge} aria-hidden="true">{number(badge.value)}{badge.over ? "+" : ""}</span>}
      </button>
      <span className="sr-only" role="status">{badge ? label : ""}</span>
      {open && (
        <div className={s.pop} role="dialog" aria-label={t("shell.bell.title")}>
          <b className={s.head}>{t("shell.bell.title")}</b>
          {shownNotices.length > 0 && (
            <ul className={s.list}>
              {shownNotices.map((n) => (
                <li key={n.id}>
                  <Link href="/app/partnerships" className={s.item} onClick={() => setOpen(false)}>
                    <span className={s.dot} aria-hidden="true"><Icon name="users" size="s" /></span>
                    <span className={s.text}>
                      <span className={s.name}>{t(n.key)}</span>
                      <span className={s.meta}>{relative(n.created_at)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {(shownCounts.orders > 0 || shownCounts.bookings > 0) && (
            <ul className={s.list}>
              {shownCounts.orders > 0 && (
                <li>
                  <Link href="/app/orders" className={s.item} onClick={() => setOpen(false)}>
                    <span className={s.dot} aria-hidden="true"><Icon name="gem" size="s" /></span>
                    <span className={s.text}><span className={s.name}>{t("commerce.bellOrders", { n: shownCounts.orders })}</span></span>
                  </Link>
                </li>
              )}
              {shownCounts.bookings > 0 && (
                <li>
                  <Link href="/app/bookings" className={s.item} onClick={() => setOpen(false)}>
                    <span className={s.dot} aria-hidden="true"><Icon name="clock" size="s" /></span>
                    <span className={s.text}><span className={s.name}>{t("commerce.bellBookings", { n: shownCounts.bookings })}</span></span>
                  </Link>
                </li>
              )}
            </ul>
          )}
          {shown.length === 0 && shownCounts.orders === 0 && shownCounts.bookings === 0 && shownNotices.length === 0 ? (
            <p className={s.empty}>{t("shell.bell.empty")}</p>
          ) : shown.length === 0 ? null : (
            <ul className={s.list}>
              {shown.map((l) => (
                <li key={l.id}>
                  <Link href={`/app/contacts?lead=${l.id}`} className={s.item} onClick={() => setOpen(false)}>
                    <span className={s.dot} aria-hidden="true"><Icon name={l.kind === "meeting_request" ? "clock" : "adduser"} size="s" /></span>
                    <span className={s.text}>
                      <span className={s.name}>{t(bellItemKey(l.kind), { name: l.name })}</span>
                      <span className={s.meta}>{[l.card_name, relative(l.created_at)].filter(Boolean).join(" · ")}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link href="/app/contacts" className={s.all} onClick={() => setOpen(false)}>{t("shell.bell.seeAll")}</Link>
        </div>
      )}
    </div>
  );
}
