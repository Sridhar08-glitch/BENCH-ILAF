// What the assistant's action buttons do. The assistant only names an action; the browser runs it with the person's own sign-in,
// and only after the person said yes. Each action uses an endpoint the app already has.
import { api, ApiError } from "@/lib/api";
import { crm } from "@/lib/crm/api";
import type { MessageKey, TFunction } from "@/lib/i18n";
import { tk } from "@/lib/i18n";
import { apiErrorText } from "@/lib/i18n/api-error";
import { draftBody, saveBotDraft, type AssistantProfile, type BotMsg } from "./bot";
import type { BotActionId } from "./types";

export interface ActionContext {
  t: TFunction;
  profile?: AssistantProfile;
  workspaceId?: string;
  history: BotMsg[];
  /** Go to a page inside the app (or the public contact page). */
  go: (href: string) => void;
  /** Start the live chat with the conversation attached. */
  talk: () => void;
  /** Leave this page for an outside address (the billing portal). */
  leave: (url: string) => void;
}

/** The line shown in the chat when an action ends. */
export interface ActionResult { ok: boolean; text: string }

const OK: Record<"reset" | "verify" | "reportOff" | "reportOn" | "ticket" | "portal", MessageKey> = {
  reset: tk("support.bot.act.resetOk"),
  verify: tk("support.bot.act.verifyOk"),
  reportOff: tk("support.bot.act.reportOff"),
  reportOn: tk("support.bot.act.reportOn"),
  ticket: tk("support.bot.act.ticketOk"),
  portal: tk("support.bot.act.portalOpening"),
};

const fail = (c: ActionContext, e: unknown): ActionResult => ({ ok: false, text: apiErrorText(e, c.t, "support.bot.act.failed") });
const needSignIn = (c: ActionContext): ActionResult => ({ ok: false, text: c.t("support.bot.act.needSignIn") });

export async function runBotAction(id: BotActionId, c: ActionContext): Promise<ActionResult> {
  const { t, profile } = c;
  const email = profile?.email ?? "";
  switch (id) {
    case "reset_password_email": {
      if (!email) return needSignIn(c);
      try {
        await api.forgot(email);
        return { ok: true, text: t(OK.reset, { email }) };
      } catch (e) {
        return fail(c, e);
      }
    }
    case "resend_verification": {
      if (!email) return needSignIn(c);
      try {
        await api.resendVerification();
        return { ok: true, text: t(OK.verify, { email }) };
      } catch (e) {
        // An older server has no separate call. A password link also proves the address, so it is the same help.
        if (e instanceof ApiError && (e.status === 404 || e.status === 405)) {
          try {
            await api.forgot(email);
            return { ok: true, text: t(OK.verify, { email }) };
          } catch (e2) {
            return fail(c, e2);
          }
        }
        return fail(c, e);
      }
    }
    case "weekly_report_off":
    case "weekly_report_on": {
      if (!c.workspaceId) return needSignIn(c);
      const on = id === "weekly_report_on";
      // The company report belongs to owners and admins of a company; everybody has the personal one.
      const body: { personal_report: boolean; company_report?: boolean } = { personal_report: on };
      if (profile?.canCompanyReport) body.company_report = on;
      try {
        await crm.updateReportPrefs(c.workspaceId, body);
        return { ok: true, text: t(on ? OK.reportOn : OK.reportOff) };
      } catch (e) {
        return fail(c, e);
      }
    }
    case "open_billing_portal": {
      if (!c.workspaceId) return needSignIn(c);
      try {
        const r = await api.billingPortal(c.workspaceId);
        if (!r.url) return { ok: false, text: t("support.bot.act.portalDown") };
        c.leave(r.url);
        return { ok: true, text: t(OK.portal) };
      } catch (e) {
        // 503: the payment service is not set up or is down; 409: this plan has no card to manage.
        if (e instanceof ApiError && e.status === 503) return { ok: false, text: t("support.bot.act.portalDown") };
        if (e instanceof ApiError && e.status === 409) return { ok: false, text: t("support.bot.act.portalNone") };
        return fail(c, e);
      }
    }
    case "open_ticket": {
      saveBotDraft({ subject: t("support.bot.ticketSubject"), body: draftBody(c.history) });
      c.go(profile?.email ? "/app/support/new" : "/contact");
      return { ok: true, text: t(OK.ticket) };
    }
    case "talk_to_human": {
      c.talk();
      return { ok: true, text: "" };
    }
  }
}
