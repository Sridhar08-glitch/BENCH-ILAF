"use client";

// People and cards: one search box over names, e-mail addresses, card codes and companies; the list of every card and the
// list of every person below it; a card drawer with suspend and restore; a person page with sign-in methods and sessions.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { Dialog } from "@/components/ops/shared";
import { useI18n } from "@/lib/i18n/client";
import { sa, type AccountType } from "@/lib/staff-admin/api";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_KEYS } from "@/lib/staff-admin/people";
import { cardStatusWord } from "@/lib/staff-admin/card-data";
import { fmtDay, fmtNumber, fmtWhen } from "@/lib/staff-admin/format";
import { freeWeekWords, renewalTone, renewalWord } from "@/lib/staff-admin/billing";
import CardsList from "./CardsList";
import { StaffCardThumb } from "./StaffCardThumb";
import PeopleList from "./PeopleList";
import { Await, Page, Pill, ReasonDialog, RoleButton, toneOf, useDebounced } from "./ui";

export function CardDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [dlg, setDlg] = useState<"suspend" | "restore" | null>(null);
  const q = useQuery({ queryKey: ["staff-card", id], queryFn: () => sa.card(id) });
  const refresh = async (msg: string) => { toast(msg); await qc.invalidateQueries(); };
  return (
    <Dialog title={t("staff.pe.card")} onClose={onClose} wide>
      <Await q={q}>
        {(d) => {
          const c = d.card;
          return (
            <div style={{ display: "grid", gap: 14 }}>
              <div className="row" style={{ alignItems: "flex-start", gap: 16 }}>
                <StaffCardThumb card={c} width={200} />
                <div style={{ display: "grid", gap: 6, minWidth: 220, flex: 1 }}>
                  <h3 style={{ fontSize: 18 }}>{c.name || t("staff.pe.noName")}</h3>
                  <span className="sub">{c.title}{c.company ? `, ${c.company}` : ""}</span>
                  <span className="row"><Pill tone={toneOf(c.status)}>{cardStatusWord(c)}</Pill></span>
                  <span>{t("staff.pe.companyLabel")} <Link href={`/staff/companies/${d.company.id}`}>{d.company.name}</Link></span>
                  <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "4px 14px", margin: 0 }}>
                    <dt className="hint">{t("staff.pe.owner")}</dt><dd style={{ margin: 0, overflowWrap: "anywhere" }}>{c.owner ? `${c.owner.full_name ? `${c.owner.full_name}, ` : ""}${c.owner.email}` : t("staff.pe.none")}</dd>
                    <dt className="hint">{t("staff.pe.holderEmail")}</dt><dd style={{ margin: 0, overflowWrap: "anywhere" }}>{d.details.holder_email || t("staff.pe.none")}</dd>
                    {d.details.card_email && <><dt className="hint">{t("staff.pe.cardEmail")}</dt><dd style={{ margin: 0, overflowWrap: "anywhere" }}>{d.details.card_email}</dd></>}
                    <dt className="hint">{t("staff.pe.created")}</dt><dd style={{ margin: 0 }}>{fmtDay(d.details.created_at)}</dd>
                  </dl>
                  <span className="hint">{t("staff.pe.stats", { views: fmtNumber(c.stats.views), scans: fmtNumber(c.stats.scans), saves: fmtNumber(c.stats.saves), leads: fmtNumber(c.stats.leads) })}</span>
                  <span><a href={c.public_url} target="_blank" rel="noopener noreferrer" onClick={() => { void sa.lookPublicPage(c.id).catch(() => undefined); }}>{t("staff.pe.openPublic")}</a> <span className="hint">({t("staff.pe.code")} {c.public_code})</span></span>
                  <div className="row">
                    {c.status === "suspended"
                      ? <RoleButton perm="suspendCard" onClick={() => setDlg("restore")}>{t("staff.pe.restoreCard")}</RoleButton>
                      : <RoleButton perm="suspendCard" className="btn danger" onClick={() => setDlg("suspend")}>{t("staff.pe.suspendCard")}</RoleButton>}
                  </div>
                </div>
              </div>
              {d.reports.length > 0 && (
                <section><h4>{t("staff.pe.reportsAbout")}</h4>
                  {d.reports.map((r) => <div key={r.id} className="row"><Link href={`/staff/abuse?open=${r.id}`}>{r.reason}</Link><Pill tone={toneOf(r.status)}>{r.status}</Pill><span className="hint">{fmtWhen(r.created_at)}</span></div>)}
                </section>
              )}
              <section><h4>{t("staff.pe.history")}</h4>
                {d.history.length === 0 && <span className="hint">{t("staff.pe.nothingRecorded")}</span>}
                {d.history.map((h, i) => <div key={i} className="row" style={{ justifyContent: "space-between" }}><span>{h.text} <span className="hint">{t("staff.pe.by", { who: h.who || t("staff.ov.system"), kind: h.kind })}</span></span><span className="hint">{fmtWhen(h.at)}</span></div>)}
              </section>
              {dlg === "suspend" && <ReasonDialog title={t("staff.pe.suspendName", { name: c.name })} text={t("staff.pe.suspendText")} confirm={t("staff.co.suspend")} danger onClose={() => setDlg(null)} onConfirm={async (r) => { await sa.suspendCard(c.id, r); await refresh(t("staff.pe.cardSuspended")); }} />}
              {dlg === "restore" && <ReasonDialog title={t("staff.pe.restoreName", { name: c.name })} minLength={0} confirm={t("staff.co.restore")} onClose={() => setDlg(null)} onConfirm={async (r) => { await sa.restoreCard(c.id, r || "Restored"); await refresh(t("staff.pe.cardRestored")); }} />}
            </div>
          );
        }}
      </Await>
    </Dialog>
  );
}

export function UserDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, number } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [newType, setNewType] = useState<AccountType | null>(null);
  const [pick, setPick] = useState<AccountType | "">("");
  const q = useQuery({ queryKey: ["staff-user", id], queryFn: () => sa.user(id) });
  const yesNo = (v: boolean) => (v ? t("staff.pe.yes") : t("staff.pe.no"));
  return (
    <Dialog title={t("staff.pe.person")} onClose={onClose} wide>
      <Await q={q}>
        {(u) => (
          <div style={{ display: "grid", gap: 12 }}>
            <div><h3 style={{ fontSize: 18 }}>{u.full_name || u.email}</h3><span className="sub">{u.email}</span></div>
            <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "6px 16px", margin: 0 }}>
              <dt className="hint">{t("staff.pe.signInMethods")}</dt><dd style={{ margin: 0 }}>{[u.sign_in_methods.password && t("staff.pe.password"), u.sign_in_methods.google && "Google"].filter(Boolean).join(` ${t("staff.pe.and")} `) || t("staff.pe.none")}</dd>
              <dt className="hint">{t("staff.pe.accountType")}</dt>
              <dd style={{ margin: 0 }}>
                <span className="row">
                  <b>{ACCOUNT_TYPE_KEYS[u.account_type] ? t(ACCOUNT_TYPE_KEYS[u.account_type]) : u.account_type}</b>
                  <select value={pick || u.account_type} onChange={(e) => setPick(e.target.value as AccountType)} aria-label={t("staff.pe.newAccountType")}>
                    {ACCOUNT_TYPES.map((a) => <option key={a} value={a}>{t(ACCOUNT_TYPE_KEYS[a])}</option>)}
                  </select>
                  <RoleButton perm="plans" className="btn sm" disabled={!pick || pick === u.account_type} onClick={() => setNewType(pick || null)}>{t("staff.flags.change")}</RoleButton>
                </span>
              </dd>
              <dt className="hint">{t("staff.pe.emailConfirmed")}</dt><dd style={{ margin: 0 }}>{yesNo(u.email_verified)}</dd>
              <dt className="hint">{t("staff.pe.language")}</dt><dd style={{ margin: 0 }}>{u.language ?? t("staff.pe.followsBrowser")}</dd>
              <dt className="hint">{t("staff.pe.lastSignedIn")}</dt><dd style={{ margin: 0 }}>{fmtWhen(u.last_sign_in)}</dd>
              <dt className="hint">{t("staff.co.hJoined")}</dt><dd style={{ margin: 0 }}>{fmtWhen(u.created_at)}</dd>
              <dt className="hint">{t("staff.pe.productUpdates")}</dt><dd style={{ margin: 0 }}>{yesNo(u.product_updates)}</dd>
              {u.deletion_due_at && <><dt className="hint">{t("staff.pe.deletionDue")}</dt><dd style={{ margin: 0 }}>{fmtWhen(u.deletion_due_at)}</dd></>}
            </dl>
            <section aria-label={t("staff.pe.personalPlan")}><h4>{t("staff.pe.personalPlan")}</h4>
              {(() => {
                const free = freeWeekWords(u.personal);
                return (
                  <div className="row">
                    <Pill tone={free.tone}>{free.text}</Pill>
                    {u.personal.plan && <Pill tone="accent">{u.personal.plan}</Pill>}
                    {u.personal.auto_renew !== "none" && <Pill tone={renewalTone(u.personal.auto_renew)}>{renewalWord(u.personal.auto_renew)}</Pill>}
                    {u.personal.payment_failed && <Pill tone="bad">{t("staff.co.fPaymentFailed")}</Pill>}
                    {u.personal.ends_at && u.personal.state.startsWith("paid") && <span className="hint">{t("staff.pe.periodEnds", { date: fmtDay(u.personal.ends_at) })}</span>}
                  </div>
                );
              })()}
            </section>
            <section><h4>{t("staff.co.title")}</h4>
              {u.memberships.length === 0 && <span className="hint">{t("staff.pe.noneDot")}</span>}
              {u.memberships.map((m) => (
                <div key={m.company_id} className="row">
                  {m.kind === "company" ? <Link href={`/staff/companies/${m.company_id}`}>{m.company}</Link> : <span>{t("staff.pe.personalSpace")}</span>}<Pill>{m.role}</Pill><Pill tone={toneOf(m.status)}>{m.status}</Pill>
                  {m.share_contacts != null && <Pill tone={m.share_contacts ? "ok" : ""}>{m.share_contacts ? t("staff.pe.sharesContacts") : t("staff.pe.noSharesContacts")}</Pill>}
                </div>
              ))}
            </section>
            <section><h4>{t("staff.pe.sessions")}</h4>
              {u.sessions.length === 0 && <span className="hint">{t("staff.pe.noSessions")}</span>}
              {u.sessions.map((s) => <div key={s.id} className="hint">{t("staff.pe.sessionLine", { started: fmtWhen(s.started_at), until: fmtWhen(s.expires_at) })}</div>)}
              <div style={{ marginBlockStart: 8 }}><RoleButton perm="signOutUser" className="btn danger sm" onClick={() => setConfirm(true)}>{t("staff.pe.signOutEverywhere")}</RoleButton></div>
            </section>
            {newType && (
              <ReasonDialog title={t("staff.pe.changeTypeTo", { type: t(ACCOUNT_TYPE_KEYS[newType]) })} text={t("staff.pe.changeTypeText")} confirm={t("staff.flags.change")} onClose={() => setNewType(null)}
                onConfirm={async (reason) => { await sa.setAccountType(id, newType, reason); toast(t("staff.pe.typeChanged")); setPick(""); await qc.invalidateQueries(); }} />
            )}
            {confirm && (
              <ReasonDialog title={t("staff.pe.signOutTitle")} text={t("staff.pe.signOutText")} confirm={t("staff.pe.signOut")} danger onClose={() => setConfirm(false)}
                onConfirm={async (reason) => { const r = await sa.signOutUser(id, reason); toast(t("staff.pe.sessionsEnded", { n: number(r.revoked) })); await qc.invalidateQueries({ queryKey: ["staff-user", id] }); }} />
            )}
          </div>
        )}
      </Await>
    </Dialog>
  );
}

export default function People() {
  const { t } = useI18n();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [card, setCard] = useState<string | null>(null);
  const [user, setUser] = useState<string | null>(params.get("user"));
  const term = useDebounced(q.trim());
  const res = useQuery({ queryKey: ["staff-search", term], queryFn: () => sa.search(term), enabled: term.length >= 2, placeholderData: (p) => p });
  return (
    <Page title={t("staff.pe.title")} sub={t("staff.pe.sub")}>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("staff.pe.searchPlaceholder")} aria-label={t("staff.pe.search")} style={{ maxWidth: 480 }} autoFocus />
      <CardsList term={term} onOpen={setCard} />
      <h2 style={{ fontSize: 16 }}>{t("staff.pe.people")}</h2>
      <PeopleList term={term} onOpen={setUser} />
      {term.length >= 2 && res.data && (
        <>
          {res.data.companies.length > 0 && (
            <section style={{ display: "grid", gap: 6 }}><h2 style={{ fontSize: 16 }}>{t("staff.co.title")}</h2>
              {res.data.companies.map((c) => <Link key={c.id} href={`/staff/companies/${c.id}`} className="panel" style={{ padding: 10, textDecoration: "none" }}><b>{c.name}</b> <span className="hint">{c.owner_email}</span></Link>)}
            </section>
          )}
          {res.data.companies.length === 0 && <span className="hint">{t("staff.pe.noCompanyMatch")}</span>}
        </>
      )}
      {card && <CardDrawer id={card} onClose={() => setCard(null)} />}
      {user && <UserDrawer id={user} onClose={() => setUser(null)} />}
    </Page>
  );
}
