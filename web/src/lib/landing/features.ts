// Generated shape of the "Everything inside" lists: for each area its tile words and its features, as message keys.
// The words are in i18n/en/home.ts (home.more.* for the tile, home.f.* for the features).
import { tk } from "@/lib/i18n";
import type { MessageKey } from "@/lib/i18n";
import type { FeatureGroupId } from "./content";

export interface FeatureText { title: MessageKey; text: MessageKey }
export interface FeatureGroupText { title: MessageKey; sub: MessageKey; chips: readonly MessageKey[]; items: readonly FeatureText[] }

export const FEATURE_TEXT: Record<FeatureGroupId, FeatureGroupText> = {
  cards: {
    title: tk("home.more.cards.t"), sub: tk("home.more.cards.s"),
    chips: [tk("home.more.cards.c1"), tk("home.more.cards.c2"), tk("home.more.cards.c3")],
    items: [
      { title: tk("home.f.cards.1.t"), text: tk("home.f.cards.1.d") },
      { title: tk("home.f.cards.2.t"), text: tk("home.f.cards.2.d") },
      { title: tk("home.f.cards.3.t"), text: tk("home.f.cards.3.d") },
      { title: tk("home.f.cards.4.t"), text: tk("home.f.cards.4.d") },
      { title: tk("home.f.cards.5.t"), text: tk("home.f.cards.5.d") },
      { title: tk("home.f.cards.6.t"), text: tk("home.f.cards.6.d") },
      { title: tk("home.f.cards.7.t"), text: tk("home.f.cards.7.d") },
      { title: tk("home.f.cards.8.t"), text: tk("home.f.cards.8.d") },
    ],
  },
  share: {
    title: tk("home.more.share.t"), sub: tk("home.more.share.s"),
    chips: [tk("home.more.share.c1"), tk("home.more.share.c2"), tk("home.more.share.c3")],
    items: [
      { title: tk("home.f.share.1.t"), text: tk("home.f.share.1.d") },
      { title: tk("home.f.share.2.t"), text: tk("home.f.share.2.d") },
      { title: tk("home.f.share.3.t"), text: tk("home.f.share.3.d") },
      { title: tk("home.f.share.4.t"), text: tk("home.f.share.4.d") },
      { title: tk("home.f.share.5.t"), text: tk("home.f.share.5.d") },
      { title: tk("home.f.share.6.t"), text: tk("home.f.share.6.d") },
      { title: tk("home.f.share.7.t"), text: tk("home.f.share.7.d") },
      { title: tk("home.f.share.8.t"), text: tk("home.f.share.8.d") },
      { title: tk("home.f.share.9.t"), text: tk("home.f.share.9.d") },
    ],
  },
  contacts: {
    title: tk("home.more.contacts.t"), sub: tk("home.more.contacts.s"),
    chips: [tk("home.more.contacts.c1"), tk("home.more.contacts.c2"), tk("home.more.contacts.c3")],
    items: [
      { title: tk("home.f.contacts.1.t"), text: tk("home.f.contacts.1.d") },
      { title: tk("home.f.contacts.2.t"), text: tk("home.f.contacts.2.d") },
      { title: tk("home.f.contacts.3.t"), text: tk("home.f.contacts.3.d") },
      { title: tk("home.f.contacts.4.t"), text: tk("home.f.contacts.4.d") },
      { title: tk("home.f.contacts.5.t"), text: tk("home.f.contacts.5.d") },
      { title: tk("home.f.contacts.6.t"), text: tk("home.f.contacts.6.d") },
      { title: tk("home.f.contacts.7.t"), text: tk("home.f.contacts.7.d") },
      { title: tk("home.f.contacts.8.t"), text: tk("home.f.contacts.8.d") },
      { title: tk("home.f.contacts.9.t"), text: tk("home.f.contacts.9.d") },
    ],
  },
  store: {
    title: tk("home.more.store.t"), sub: tk("home.more.store.s"),
    chips: [tk("home.more.store.c1"), tk("home.more.store.c2"), tk("home.more.store.c3"), tk("home.more.store.c4")],
    items: [
      { title: tk("home.f.store.1.t"), text: tk("home.f.store.1.d") },
      { title: tk("home.f.store.2.t"), text: tk("home.f.store.2.d") },
      { title: tk("home.f.store.3.t"), text: tk("home.f.store.3.d") },
      { title: tk("home.f.store.4.t"), text: tk("home.f.store.4.d") },
      { title: tk("home.f.store.5.t"), text: tk("home.f.store.5.d") },
      { title: tk("home.f.store.6.t"), text: tk("home.f.store.6.d") },
      { title: tk("home.f.store.7.t"), text: tk("home.f.store.7.d") },
      { title: tk("home.f.store.8.t"), text: tk("home.f.store.8.d") },
      { title: tk("home.f.store.9.t"), text: tk("home.f.store.9.d") },
      { title: tk("home.f.store.10.t"), text: tk("home.f.store.10.d") },
    ],
  },
  events: {
    title: tk("home.more.events.t"), sub: tk("home.more.events.s"),
    chips: [tk("home.more.events.c1"), tk("home.more.events.c2"), tk("home.more.events.c3")],
    items: [
      { title: tk("home.f.events.1.t"), text: tk("home.f.events.1.d") },
      { title: tk("home.f.events.2.t"), text: tk("home.f.events.2.d") },
      { title: tk("home.f.events.3.t"), text: tk("home.f.events.3.d") },
      { title: tk("home.f.events.4.t"), text: tk("home.f.events.4.d") },
      { title: tk("home.f.events.5.t"), text: tk("home.f.events.5.d") },
      { title: tk("home.f.events.6.t"), text: tk("home.f.events.6.d") },
      { title: tk("home.f.events.7.t"), text: tk("home.f.events.7.d") },
      { title: tk("home.f.events.8.t"), text: tk("home.f.events.8.d") },
    ],
  },
  network: {
    title: tk("home.more.network.t"), sub: tk("home.more.network.s"),
    chips: [tk("home.more.network.c1"), tk("home.more.network.c2"), tk("home.more.network.c3"), tk("home.more.network.c4")],
    items: [
      { title: tk("home.f.network.1.t"), text: tk("home.f.network.1.d") },
      { title: tk("home.f.network.2.t"), text: tk("home.f.network.2.d") },
      { title: tk("home.f.network.3.t"), text: tk("home.f.network.3.d") },
      { title: tk("home.f.network.4.t"), text: tk("home.f.network.4.d") },
      { title: tk("home.f.network.5.t"), text: tk("home.f.network.5.d") },
      { title: tk("home.f.network.6.t"), text: tk("home.f.network.6.d") },
      { title: tk("home.f.network.7.t"), text: tk("home.f.network.7.d") },
      { title: tk("home.f.network.8.t"), text: tk("home.f.network.8.d") },
    ],
  },
  teams: {
    title: tk("home.more.teams.t"), sub: tk("home.more.teams.s"),
    chips: [tk("home.more.teams.c1"), tk("home.more.teams.c2"), tk("home.more.teams.c3")],
    items: [
      { title: tk("home.f.teams.1.t"), text: tk("home.f.teams.1.d") },
      { title: tk("home.f.teams.2.t"), text: tk("home.f.teams.2.d") },
      { title: tk("home.f.teams.3.t"), text: tk("home.f.teams.3.d") },
      { title: tk("home.f.teams.4.t"), text: tk("home.f.teams.4.d") },
      { title: tk("home.f.teams.5.t"), text: tk("home.f.teams.5.d") },
      { title: tk("home.f.teams.6.t"), text: tk("home.f.teams.6.d") },
      { title: tk("home.f.teams.7.t"), text: tk("home.f.teams.7.d") },
      { title: tk("home.f.teams.8.t"), text: tk("home.f.teams.8.d") },
      { title: tk("home.f.teams.9.t"), text: tk("home.f.teams.9.d") },
    ],
  },
  analytics: {
    title: tk("home.more.analytics.t"), sub: tk("home.more.analytics.s"),
    chips: [tk("home.more.analytics.c1"), tk("home.more.analytics.c2"), tk("home.more.analytics.c3")],
    items: [
      { title: tk("home.f.analytics.1.t"), text: tk("home.f.analytics.1.d") },
      { title: tk("home.f.analytics.2.t"), text: tk("home.f.analytics.2.d") },
      { title: tk("home.f.analytics.3.t"), text: tk("home.f.analytics.3.d") },
      { title: tk("home.f.analytics.4.t"), text: tk("home.f.analytics.4.d") },
      { title: tk("home.f.analytics.5.t"), text: tk("home.f.analytics.5.d") },
      { title: tk("home.f.analytics.6.t"), text: tk("home.f.analytics.6.d") },
      { title: tk("home.f.analytics.7.t"), text: tk("home.f.analytics.7.d") },
    ],
  },
  tools: {
    title: tk("home.more.tools.t"), sub: tk("home.more.tools.s"),
    chips: [tk("home.more.tools.c1"), tk("home.more.tools.c2"), tk("home.more.tools.c3")],
    items: [
      { title: tk("home.f.tools.1.t"), text: tk("home.f.tools.1.d") },
      { title: tk("home.f.tools.2.t"), text: tk("home.f.tools.2.d") },
      { title: tk("home.f.tools.3.t"), text: tk("home.f.tools.3.d") },
      { title: tk("home.f.tools.4.t"), text: tk("home.f.tools.4.d") },
      { title: tk("home.f.tools.5.t"), text: tk("home.f.tools.5.d") },
    ],
  },
  account: {
    title: tk("home.more.account.t"), sub: tk("home.more.account.s"),
    chips: [tk("home.more.account.c1"), tk("home.more.account.c2"), tk("home.more.account.c3")],
    items: [
      { title: tk("home.f.account.1.t"), text: tk("home.f.account.1.d") },
      { title: tk("home.f.account.2.t"), text: tk("home.f.account.2.d") },
      { title: tk("home.f.account.3.t"), text: tk("home.f.account.3.d") },
      { title: tk("home.f.account.4.t"), text: tk("home.f.account.4.d") },
      { title: tk("home.f.account.5.t"), text: tk("home.f.account.5.d") },
      { title: tk("home.f.account.6.t"), text: tk("home.f.account.6.d") },
      { title: tk("home.f.account.7.t"), text: tk("home.f.account.7.d") },
      { title: tk("home.f.account.8.t"), text: tk("home.f.account.8.d") },
      { title: tk("home.f.account.9.t"), text: tk("home.f.account.9.d") },
    ],
  },
};
