"use client";

// Settings, Sign-in methods (company owners, Enterprise): single sign-on through the company's own identity provider (OpenID Connect).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { Switch } from "@/components/app/Switch";
import { useToast } from "@/components/app/ui";
import { EnterpriseLock } from "@/components/app/EnterpriseLock";
import { useWs } from "@/components/app/WorkspaceContext";
import { ssoApi } from "@/lib/account-api";
import { keys, useWorkspaceDetail } from "@/lib/hooks";
import { apiErrorText, apiFieldText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { ApiError } from "@/lib/api";
import { copyText } from "@/lib/tools/clipboard";
import { domainChoices, enforceNeedsWarning, sortPeople, toggleDomain } from "@/lib/sso";

const STEPS_ENTRA = ["settings.ssoHelpEntra1", "settings.ssoHelpEntra2", "settings.ssoHelpEntra3", "settings.ssoHelpEntra4", "settings.ssoHelpEntra5"] as const;
const STEPS_GOOGLE = ["settings.ssoHelpGoogle1", "settings.ssoHelpGoogle2", "settings.ssoHelpGoogle3", "settings.ssoHelpGoogle4"] as const;

interface FormState {
  issuer: string;
  client_id: string;
  secret: string;
  domains: string[];
  enabled: boolean;
  jit: boolean;
  enforce: boolean;
  upn: boolean;
}

export function SsoPanel() {
  const { current, isCompany, role, has } = useWs();
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const owner = isCompany && role === "owner";
  const unlocked = has("sign_in_rules");
  const detail = useWorkspaceDetail(owner ? current.id : "");
  const sso = useQuery({ queryKey: ["sso", current.id], queryFn: () => ssoApi.get(current.id), enabled: owner });
  const people = useQuery({ queryKey: ["sso-people", current.id], queryFn: () => ssoApi.people(current.id), enabled: owner && unlocked && !!sso.data?.configured });
  const [form, setForm] = useState<FormState | null>(null);
  const [err, setErr] = useState("");
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [testNote, setTestNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<"" | "save" | "test" | "remove">("");
  if (!owner || !sso.data) return null;
  if (!unlocked) {
    return (
      <div className="panel card">
        <div className="head"><h2><span className="chip"><Icon name="lock" size="s" /></span>{t("settings.ssoTitle")}</h2></div>
        <EnterpriseLock compact feature="sign_in_rules" />
      </div>
    );
  }

  const saved = sso.data;
  const f: FormState = form ?? { issuer: saved.issuer, client_id: saved.client_id, secret: "", domains: saved.domains, enabled: saved.enabled, jit: saved.jit_provisioning, enforce: saved.enforce, upn: saved.allow_upn_fallback };
  const set = (patch: Partial<FormState>) => setForm({ ...f, ...patch });
  const verified = detail.data?.security?.verified_domains ?? [];
  const choices = domainChoices(verified, f.domains);

  async function save() {
    setErr("");
    setFieldErr({});
    setBusy("save");
    try {
      const next = await ssoApi.save(current.id, {
        issuer: f.issuer.trim(),
        client_id: f.client_id.trim(),
        ...(f.secret.trim() ? { client_secret: f.secret.trim() } : {}),
        domains: f.domains,
        enabled: f.enabled,
        jit_provisioning: f.jit,
        enforce: f.enforce,
        allow_upn_fallback: f.upn,
      });
      qc.setQueryData(["sso", current.id], next);
      await qc.invalidateQueries({ queryKey: keys.workspace(current.id) });
      setForm(null);
      setTestNote(null);
      toast(t("settings.ssoSaved"));
    } catch (e) {
      if (e instanceof ApiError) {
        const out: Record<string, string> = {};
        for (const name of Object.keys(e.fields)) out[name] = apiFieldText(e, name, t) ?? e.fields[name][0];
        setFieldErr(out);
        if (!Object.keys(out).length || e.code !== "validation_error") setErr(apiErrorText(e, t, "settings.saveFailed"));
      } else setErr(t("settings.saveFailed"));
    } finally {
      setBusy("");
    }
  }

  async function test() {
    setErr("");
    setBusy("test");
    try {
      const r = await ssoApi.test(current.id);
      qc.setQueryData(["sso", current.id], r.connection);
      setTestNote({ ok: r.ok, text: r.ok ? t("settings.ssoTestOk") : r.step === "keys" ? t("settings.ssoTestKeys") : t("settings.ssoTestDiscovery") });
    } catch (e) {
      setErr(apiErrorText(e, t, "settings.saveFailed"));
    } finally {
      setBusy("");
    }
  }

  async function resetPerson(userId: string) {
    setErr("");
    setBusy("test");
    try {
      await ssoApi.resetPerson(current.id, userId);
      await qc.invalidateQueries({ queryKey: ["sso-people", current.id] });
      toast(t("settings.ssoResetDone"));
    } catch (e) {
      setErr(apiErrorText(e, t, "settings.saveFailed"));
    } finally {
      setBusy("");
    }
  }

  async function remove() {
    setErr("");
    setBusy("remove");
    try {
      await ssoApi.remove(current.id);
      await qc.invalidateQueries({ queryKey: ["sso", current.id] });
      setForm(null);
      setTestNote(null);
      toast(t("settings.ssoRemoved"));
    } catch (e) {
      setErr(apiErrorText(e, t, "settings.saveFailed"));
    } finally {
      setBusy("");
    }
  }

  return (
    <form className="panel card" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="head">
        <h2><span className="chip"><Icon name="lock" size="s" /></span>{t("settings.ssoTitle")}</h2>
        <span className="hint">{saved.enabled ? t("settings.ssoStatusOn") : t("settings.ssoStatusOff")}</span>
      </div>
      <div className="hint">{t("settings.ssoIntro")}</div>
      <label>
        {t("settings.ssoRedirect")}
        <span style={{ display: "flex", gap: 8 }}>
          <input className="ltr" dir="ltr" readOnly value={saved.redirect_uri} onFocus={(e) => e.currentTarget.select()} />
          <button type="button" className="btn ghost sm" onClick={() => void copyText(saved.redirect_uri).then(() => toast(t("settings.ssoCopied")))}>{t("settings.ssoCopy")}</button>
        </span>
      </label>
      <div className="hint">{t("settings.ssoRedirectHint")}</div>
      <label>
        {t("settings.ssoIssuer")}
        <input className="ltr" dir="ltr" type="url" autoComplete="off" placeholder="https://" value={f.issuer} aria-invalid={!!fieldErr.issuer} onChange={(e) => set({ issuer: e.target.value })} />
        {fieldErr.issuer && <span className="err" role="alert">{fieldErr.issuer}</span>}
      </label>
      <div className="hint">{t("settings.ssoIssuerHint")}</div>
      <label>
        {t("settings.ssoClientId")}
        <input className="ltr" dir="ltr" autoComplete="off" value={f.client_id} aria-invalid={!!fieldErr.client_id} onChange={(e) => set({ client_id: e.target.value })} />
        {fieldErr.client_id && <span className="err" role="alert">{fieldErr.client_id}</span>}
      </label>
      <label>
        {t("settings.ssoSecret")}
        <input className="ltr" dir="ltr" type="password" autoComplete="new-password" value={f.secret} aria-invalid={!!fieldErr.client_secret} onChange={(e) => set({ secret: e.target.value })} />
        {fieldErr.client_secret && <span className="err" role="alert">{fieldErr.client_secret}</span>}
      </label>
      <div className="hint">{saved.has_secret ? t("settings.ssoSecretSaved") : t("settings.ssoSecretHint")}</div>

      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend>{t("settings.ssoDomains")}</legend>
        {choices.length === 0 ? (
          <div className="hint">{t("settings.ssoNoDomains")}</div>
        ) : (
          choices.map((c) => (
            <label key={c.domain} style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input type="checkbox" checked={f.domains.includes(c.domain)} onChange={() => set({ domains: toggleDomain(f.domains, c.domain) })} />
              <span className="ltr" dir="ltr">{c.domain}</span>
              {!c.verified && <small>({t("settings.ssoDomainLost")})</small>}
            </label>
          ))
        )}
        <div className="hint">{t("settings.ssoDomainsHint")}</div>
        {fieldErr.domains && <span className="err" role="alert">{fieldErr.domains}</span>}
      </fieldset>

      <div className="toggle first">
        <div>{t("settings.ssoEnabled")}<small>{t("settings.ssoEnabledHint")}</small></div>
        <Switch checked={f.enabled} onChange={(on) => set({ enabled: on, ...(on ? {} : { enforce: false }) })} label={t("settings.ssoEnabled")} />
      </div>
      <div className="toggle">
        <div>{t("settings.ssoJit")}<small>{t("settings.ssoJitHint")}</small></div>
        <Switch checked={f.jit} onChange={(on) => set({ jit: on })} label={t("settings.ssoJit")} />
      </div>
      <div className="toggle">
        <div>{t("settings.ssoEnforce")}<small>{t("settings.ssoEnforceHint")}</small></div>
        <Switch checked={f.enforce} onChange={(on) => set({ enforce: on, ...(on ? { enabled: true } : {}) })} label={t("settings.ssoEnforce")} />
      </div>
      <div className="toggle">
        <div>{t("settings.ssoUpn")}<small>{t("settings.ssoUpnHint")}</small></div>
        <Switch checked={f.upn} onChange={(on) => set({ upn: on })} label={t("settings.ssoUpn")} />
      </div>
      {enforceNeedsWarning(f.enforce, saved.enforce) && <div className="notice warn" role="status"><div className="grow">{t("settings.ssoEnforceWarn")}</div></div>}
      {saved.last_error && <div className="notice bad" role="status"><div className="grow">{t("settings.ssoProblem")}</div></div>}
      {testNote && <div className={testNote.ok ? "notice" : "notice bad"} role="status"><div className="grow">{testNote.text}</div></div>}
      {err && <span className="err" role="alert">{err}</span>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="submit" className="btn" disabled={busy !== ""}>{t("settings.ssoSave")}</button>
        {saved.configured && <button type="button" className="btn ghost" disabled={busy !== ""} onClick={() => void test()}>{busy === "test" ? t("settings.ssoTesting") : t("settings.ssoTest")}</button>}
        {saved.configured && <button type="button" className="btn ghost" disabled={busy !== ""} onClick={() => void remove()}>{t("settings.ssoRemove")}</button>}
      </div>

      {saved.configured && people.data && people.data.length > 0 && (
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend>{t("settings.ssoPeople")}</legend>
          <div className="hint">{t("settings.ssoPeopleHint")}</div>
          {sortPeople(people.data).map((p) => (
            <div key={p.user_id} style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
              <span><span className="ltr" dir="ltr">{p.email}</span> <small>{p.linked ? t("settings.ssoLinked") : t("settings.ssoNotLinked")}</small></span>
              {p.linked && <button type="button" className="btn ghost sm" disabled={busy !== ""} onClick={() => void resetPerson(p.user_id)}>{t("settings.ssoReset")}</button>}
            </div>
          ))}
        </fieldset>
      )}

      <details>
        <summary>{t("settings.ssoHelpTitle")}</summary>
        <h3>{t("settings.ssoHelpEntra")}</h3>
        <ol>{STEPS_ENTRA.map((k) => <li key={k}>{t(k)}</li>)}</ol>
        <h3>{t("settings.ssoHelpGoogle")}</h3>
        <ol>{STEPS_GOOGLE.map((k) => <li key={k}>{t(k)}</li>)}</ol>
        <div className="hint">{t("settings.ssoHelpOther")}</div>
      </details>
    </form>
  );
}
