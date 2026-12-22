// Types written by hand from the API contract. Field names match the contract exactly.

/**
 * The numbered design from the design library (see src/lib/library). The colours are not stored: they come
 * from the face and its colourway, so the card, its icons and the area below always match.
 */
export interface Design {
  /** 1 to 400 */
  face: number;
  /** The id of a custom face made for the card's company; it replaces `face` while it is live. null (or missing) means none. */
  custom_face?: number | null;
  /** 0 to 3 pick one of the face's own four colourways; 4 is the company colours (only with a company palette) */
  colour: number;
  /** 0 is the classic face card; 1 to 27 draw a photo header from the page styles in its place (paid plans) */
  top: number;
  /** 1 to 427, how the area below the card is laid out (401 to 427 are the button sets of the page styles) */
  below: number;
  /** 0 to 400, the opening animation (0 = none, 1 = fade-up) */
  intro: number;
  /** "face" keeps each face's own fonts; otherwise one of the font keys of the picker (lib/library/text) used for the name, title and contact lines */
  font: string;
  /** 60 to 150, the size of the name, title and contact lines together, in percent */
  size: number;
  /** true shows the card photo on faces with a photo slot, false shows initials */
  photo: boolean;
  /** each button's mark uses that brand's own colour */
  brand_colors: boolean;
  /** show "Powered by" */
  foot: boolean;
  /** A company design pack: "slug/key" of a prebuilt design of a company the card's workspace may use. null or missing means a normal design. */
  pack?: string | null;
}

// ---- company design packs

export interface PackColors {
  primary: string;
  secondary: string;
  accent: string;
  ink: string;
}

/** Why the server says a person may or may not use a company's designs. */
export type PackReason = "member" | "granted" | "domain" | "not_member" | "signed_out" | "no_workspace";

export interface CompanyPackDesign {
  key: string;
  name: string;
  name_ar: string;
  description: string;
  description_ar: string;
  /** How the design works (a short word of the designer: "stack", "carousel"...). */
  mechanic: string;
  /** A web path such as /company-packs/<slug>/<key>.html */
  url: string;
}

export interface CompanyPack {
  slug: string;
  name: string;
  name_ar: string;
  sector: string;
  logo_url: string;
  colors: PackColors;
  designs: CompanyPackDesign[];
  /** true: the card's workspace may apply the designs; false: it may not; null: not known (signed out or no workspace asked). */
  can_use: boolean | null;
  reason: PackReason;
}

/** The pack of a card as the card payloads tell it (null when the pack is off or the workspace is not entitled). */
export interface CardPackInfo {
  slug: string;
  key: string;
  name: string;
  name_ar: string;
  url: string;
  logo_url: string;
  colors: PackColors;
}

/** Staff: a pack with its approval state. */
export interface StaffPackDesign extends CompanyPackDesign {
  ready: boolean;
  enabled: boolean;
}
export interface StaffCompanyPack extends Omit<CompanyPack, "designs" | "can_use" | "reason"> {
  enabled: boolean;
  approval_note: string;
  approved_at: string | null;
  approved_by_name: string;
  domains: string[];
  grants_count: number;
  sort_order?: number;
  designs: StaffPackDesign[];
}
export interface PackGrant {
  workspace_id: string;
  workspace_name: string;
  granted_at: string;
  granted_by_name?: string;
}

export interface VcardOptions {
  company: boolean;
  photo: boolean;
  phones: boolean;
  emails: boolean;
  urls: boolean;
  social: boolean;
  addr: boolean;
  note: string;
}

export type ItemKind =
  | "Mobile" | "Landline" | "WhatsApp" | "Email" | "SMS" | "Location" | "Website"
  | "Facebook" | "Instagram" | "LinkedIn" | "X" | "YouTube" | "TikTok" | "Snapchat"
  | "Telegram" | "Pinterest" | "Threads" | "GitHub" | "Behance" | "Dribbble" | "Discord"
  | "Spotify" | "SoundCloud" | "Twitch" | "Reddit" | "Medium" | "Calendly" | "AppStore"
  | "GooglePlay" | "PayPal" | "Meeting" | "Custom"
  | "Document" | "Menu" | "Vimeo" | "Loom" | "GoogleReview" | "Trustpilot" | "TripAdvisor" | "AppleMaps" | "WhatsAppChannel"
  | "Airbnb" | "Etsy" | "Shopify" | "Amazon" | "DownloadFile";

/** Icon choice for one button. null or "auto" = pick from the kind or the link's domain. */
export interface ItemIcon {
  type: "auto" | "brand" | "lucide" | "upload";
  key: string | null;
  image_url: string | null;
}

export interface CardItem {
  id?: string;
  icon?: ItemIcon | null;
  kind: ItemKind;
  value: string;
  label: string;
  on: boolean;
  order?: number;
}

export type CardStatus = "draft" | "published" | "suspended";

export interface CardStats {
  views: number;
  scans: number;
  saves: number;
  /** The number of contacts. null when the reader may not see this card's contacts (an owner or admin on an employee's card). */
  leads: number | null;
}

export type CardPurpose = "individual" | "home_business";

export interface Card {
  id: string;
  workspace_id: string;
  owner: { id: string; full_name: string; email: string } | null;
  public_code: string;
  public_url: string;
  slug: string | null;
  status: CardStatus;
  /** A private name for the owner's own list ("Work", "Personal"); never on the public page. */
  label?: string;
  /** What the card is for, chosen when it is made. */
  purpose?: CardPurpose;
  sort_order?: number;
  /** The card "My QR" and event mode open first. */
  is_default?: boolean;
  /** The company's own card (it belongs to the company, not to a person). */
  is_company?: boolean;
  name: string;
  title: string;
  company: string;
  address: string;
  /** A short text about the person (at most 300 characters), shown by the page-style headers. */
  bio?: string;
  photo_url: string | null;
  cover_url?: string | null;
  save_contact: boolean;
  /** Language of the public page: a fixed one, or "auto" (the visitor's own). */
  language?: "en" | "ar" | "auto";
  /** Keeps the card out of the public company directory. */
  hide_from_directory?: boolean;
  /** Search engines may list the public page (default off: the page carries a noindex tag). */
  seo_indexable?: boolean;
  vc: VcardOptions;
  /** Feature settings such as the exchange-contact form. */
  features?: CardFeatures;
  design: Design;
  /** The company design pack the card shows, or null (off, or the workspace is not entitled: the normal design is used). */
  pack?: CardPackInfo | null;
  /** Set when a locked company design template controls this card's look (the design above is that template's); null or missing otherwise. */
  design_lock?: { template_id: string; template_name: string } | null;
  items: CardItem[];
  created_at: string;
  updated_at: string;
  stats: CardStats;
  /** What the signed-in person may change on this card (company cards). */
  field_access?: FieldAccess;
  /** Changes of this card that wait for an admin. */
  pending_changes?: PendingChange[];
  /** Fields of the last save that were sent for approval instead of being saved. */
  submitted_for_approval?: string[];
}

/** How the exchange form treats one field. */
export type FieldMode = "off" | "optional" | "required";
export interface ExchangeSettings {
  enabled: boolean;
  fields: { email: FieldMode; phone: FieldMode; company: FieldMode; note: FieldMode };
  consent_text: string;
}
export interface CardFeatures {
  exchange: ExchangeSettings;
}
/** What the public page needs to draw the exchange form. */
export interface PublicFeatures {
  exchange: ExchangeSettings & { privacy_url: string | null };
  meeting_form: boolean;
}
/** Company lead handling. */
export interface LeadSettings {
  privacy_url: string;
  notify_admins: boolean;
  /** Who a new contact is given to when it arrives: nobody, the person holding the card, or the next employee in turn. */
  auto_assign: "off" | "card_owner" | "round_robin";
  /** Owners and admins see every contact captured on the company's cards, not only the shared or assigned ones. */
  admin_sees_all?: boolean;
}

/** Extra access an owner or admin can give one employee of a company (owners and admins always have all of it). */
export type AccessFlag = "edit_brand" | "view_leads" | "manage_team" | "view_billing";
export const ACCESS_FLAGS: AccessFlag[] = ["edit_brand", "view_leads", "manage_team", "view_billing"];

export type CardPatch = Partial<Omit<Card, "pack" | "id" | "workspace_id" | "owner" | "public_code" | "public_url" | "created_at" | "updated_at" | "stats" | "photo_url" | "cover_url" | "field_access" | "pending_changes" | "submitted_for_approval">>;

/** The per-plan product switches (backend billing/features.py). */
export type PlanFeatureKey = "store" | "events" | "network" | "suggestions" | "partnerships" | "analytics_full" | "team" | "brand" | "integrations_basic";

export type AccountType = "individual" | "home_business" | "company" | "enterprise";

export interface User {
  id: string;
  email: string;
  full_name: string;
  photo_url: string | null;
  created_at: string;
  /** Sign-in methods: whether the address is proven, a password is set, and Google is linked. */
  email_verified?: boolean;
  /** Verified profiles: show the "Verified person" badge on the personal card and in Discover (default true). */
  show_verified_badge?: boolean;
  has_password?: boolean;
  google_linked?: boolean;
  google_email?: string | null;
  /** The language the person chose ("en", "ar"); null until they choose one. */
  language?: string | null;
  /** What the person said they use BENCH for at sign-up; it picks the dashboard layout. */
  account_type?: AccountType;
  /** The person agreed to product-update e-mails (announcements). Service e-mails never depend on it. */
  product_updates?: boolean;
  /** 2-step verification: whether it is on, and the company rule that asks for it (with its deadline). */
  two_factor?: TwoFactorSummary;
}

export interface TwoFactorSummary {
  enabled: boolean;
  required: { workspace_id: string; workspace_name: string; deadline: string; enforced: boolean } | null;
}

export type SubscriptionStatus = "none" | "active" | "expired";
export interface Subscription {
  status: SubscriptionStatus;
  plan_code: string | null;
  seats_total: number;
  seats_used: number;
  starts_at: string | null;
  ends_at: string | null;
  grace_ends_at: string | null;
  live: boolean;
  /** Stripe charges again at `renews_at` (the end of the period) until the owner turns it off. */
  auto_renew?: boolean;
  /** The owner switched the renewal off: the period runs to `ends_at` and stops. */
  cancel_at_period_end?: boolean;
  renews_at?: string | null;
  /** The last renewal payment failed: the owner must fix the payment method. */
  payment_failed?: boolean;
  /** A Stripe customer exists: the owner can open the billing portal. */
  can_manage_billing?: boolean;
  /** The company may use the Enterprise-only features (Enterprise plan, or a Company period bought before Enterprise existed). */
  enterprise?: boolean;
  grandfathered?: boolean;
  features?: Partial<Record<EnterpriseFeature, boolean>>;
  /** The product features the plan includes (billing.features on the server). Absent in an older answer: nothing is locked. */
  feature_keys?: PlanFeatureKey[];
  /** The plan period: one month or one year (null before any plan). */
  interval?: "month" | "year" | null;
  plan_name?: string;
  /** Extra cards bought, and the number that applies from the next renewal (null: no change planned). */
  extra_cards?: number;
  extra_cards_next?: number | null;
  /** Cards the plan lets the workspace have (plan cards x seats, plus extra cards). */
  cards_allowed?: number;
}

export type CustomDomainStatus = "pending" | "verified" | "failed" | "expired" | "dns_broken";
export interface DnsRecord { type: "TXT" | "CNAME" | "A"; name: string; value: string }
/** A company's custom-domain claim (API_CONTRACT.md, "Custom domains"). */
export interface CustomDomainInfo {
  domain: string;
  status: CustomDomainStatus;
  /** The domain is answering visitors right now (verified or in its grace period, and the plan is Enterprise-live). */
  serving: boolean;
  verified_at: string | null;
  last_checked_at: string | null;
  /** txt_missing, txt_mismatch, cname_missing, cname_wrong, dns_error, domain_taken, dns_released; null when the last check was fine. */
  last_error: string | null;
  last_error_message: string | null;
  expires_at: string | null;
  grace_ends_at: string | null;
  records: { txt: DnsRecord; cname: DnsRecord; a: DnsRecord[]; apex: boolean };
  url: string;
}
export interface DomainCheckResult { ok: boolean; reason: string | null; txt_ok: boolean; routing_ok: boolean; message: string | null }

export type EnterpriseFeature = "departments" | "directory" | "field_rules" | "activity_log" | "integrations" | "custom_domain" | "sign_in_rules";

export type EnterpriseStatus = "requested" | "quoted" | "accepted" | "declined" | "cancelled";
/** A company's request for an Enterprise quote and, once staff answered, the quote (price per seat, per year). */
export interface EnterpriseRequest {
  id: string;
  status: EnterpriseStatus;
  seats_wanted: number;
  message: string;
  phone: string;
  quoted_seats: number | null;
  quoted_price_per_seat_minor: number | null;
  quoted_total_minor: number | null;
  currency: string;
  interval: string;
  staff_note: string;
  seats_used: number;
  created_at: string;
  quoted_at: string | null;
  decided_at: string | null;
}

export type Role = "owner" | "admin" | "employee";

export interface WorkspaceSummary {
  id: string;
  kind: "personal" | "company";
  name: string;
  role: Role;
  card_count: number;
  subscription: Subscription;
  /** The extra access flags this person holds in the company (all four for owners and admins). */
  permissions?: AccessFlag[];
}

export type BrandMode = "brand" | "light" | "dark";
export interface BrandColours {
  primary: string;
  accent: string;
  mode: BrandMode;
  /** The owner's own text colour; absent means the text colour is worked out so it is always readable. */
  text?: string;
}
/** The five card colours made from the brand colours, all "#rrggbb". */
export interface BrandPalette {
  bg: string;
  bg2: string;
  fg: string;
  acc: string;
  on: string;
}
export type LogoDisplay = "auto" | "symbol" | "symbol_name" | "full";
export type LogoPlacement = "card" | "above" | "both";
export type LogoCorner = "auto" | "tl" | "tr" | "bl" | "br";
export type LogoChip = "auto" | "always" | "never" | "white" | "black";
/** Where the owner put the logo on one design: left and top, and the width, in percent of the card. */
export interface LogoSpot {
  x: number;
  y: number;
  w: number;
}
/** The places the owner gave the logo, by design: "f12" is card face 12, "t3" is page style 3. */
export type LogoFree = Record<string, LogoSpot>;
export type ArtworkMode = "none" | "background" | "pattern" | "template";
export type TemplateZone = "A" | "B" | "C" | "D";

export interface BrandArtwork {
  mode: ArtworkMode;
  background: { kind: "sample" | "upload" | "none"; sample: string | null; strength: number };
  pattern: { enabled: boolean; size: "s" | "m" | "l"; spacing: "tight" | "normal" | "wide"; angle: 0 | -15 | -30; opacity: number; combine_with_background: boolean };
  template: { kind: "sample" | "upload" | "none"; sample: string | null; zone: TemplateZone; text_colour: string; text_size: "s" | "m" | "l" };
}

/** Everything the company brand adds (all optional: personal workspaces and older brands read the defaults). */
export interface BrandLook {
  colours?: BrandColours | null;
  palette?: BrandPalette | null;
  logo_display?: LogoDisplay;
  logo_placement?: LogoPlacement;
  logo_corner?: LogoCorner;
  logo_chip?: LogoChip;
  show_company_name?: boolean;
  /** The logo's size as a percentage of its automatic size (50 to 150). */
  logo_size?: number;
  logo_free?: LogoFree;
  artwork?: BrandArtwork;
  logo_url?: string | null;
  symbol_url?: string | null;
  background_url?: string | null;
  template_front_url?: string | null;
  template_back_url?: string | null;
}

export interface Brand extends BrandLook {
  company_name: string;
  logo_url: string | null;
  website: string;
  design: Design;
  lock_design: boolean;
  show_footer: boolean;
  /** With the design lock on, departments may still set their own face, colour, layout and opening. */
  lock_allows_departments?: boolean;
  directory_enabled?: boolean;
  directory_slug?: string | null;
}

export interface WorkspaceDetail {
  id: string;
  kind: "personal" | "company";
  name: string;
  /** The country the company chose (ISO 3166-1 alpha-2), or null. */
  country?: string | null;
  role: Role;
  brand: Brand;
  /** The company's own domain once it is VERIFIED, else null. */
  custom_domain: string | null;
  /** The claim with what to add to DNS (owner and admin of a company only). */
  custom_domain_info?: CustomDomainInfo | null;
  subscription: Subscription;
  /** Company sign-in rules (owner and admins of a company only), and the deletion date when one is scheduled. */
  security?: {
    allowed_email_domains: string[];
    require_google_signin: boolean;
    require_2fa?: boolean;
    require_2fa_since?: string | null;
    two_factor_grace_days?: number;
    reply_to_email?: string;
    verified_domains?: string[];
    suggested_email_domains?: string[];
  } | null;
  /** The company's proven e-mail domain (the "Verified company" badge), or null. */
  verified_domain?: string | null;
  deletion_due_at?: string | null;
  /** Company only: employees may list their cards in Discover (Network). Off until an owner or admin switches it on. */
  network_discover?: boolean;
}

export interface Plan {
  code: string;
  name: string;
  kind: "personal" | "company";
  interval: "year" | "month";
  price_minor: number;
  /** The price for one month (per seat for a seat plan); null or absent: the plan is sold yearly only. */
  monthly_price_minor?: number | null;
  /** How much cheaper the year is than twelve months, in whole percent; null when there is no monthly price. */
  yearly_saving_percent?: number | null;
  currency: string;
  max_cards: number;
  per_seat: boolean;
  min_seats: number;
  features: string[];
  /** Arabic name and feature lines set by staff; empty or absent means the English ones are shown. */
  name_ar?: string;
  features_ar?: string[];
  /** The product features this plan includes; the pay screens list them as "Includes". */
  feature_keys?: PlanFeatureKey[];
  /** false for the free trial plan and the retired Business plan: they are never offered for purchase. */
  purchasable?: boolean;
  /** Enterprise: no list price, the company asks for a quote. */
  by_quote?: boolean;
  /** The new plan set (month and year prices, extra cards, extras). Absent on an older answer. */
  price_month_minor?: number | null;
  price_year_minor?: number | null;
  intervals?: ("month" | "year")[];
  extra_card_month_minor?: number | null;
  extra_card_year_minor?: number | null;
  /** null: no cap. */
  max_seats?: number | null;
  /** "all" or the codes of the extras the plan includes. */
  included_extras?: "all" | string[];
  /** Customers may buy extras on this plan (Professional). */
  allow_extras?: boolean;
  /** A retired plan: never offered. */
  legacy?: boolean;
}

export interface Invoice {
  id: string;
  number: string;
  amount_minor: number;
  currency: string;
  plan_code: string;
  paid_at: string;
}

/** What invoices print as the buyer. All three are optional. */
export interface BillingProfile {
  legal_name: string;
  address: string;
  tax_id: string;
}

export interface Member {
  id: string;
  user: { id: string; full_name: string; email: string; photo_url: string | null } | null;
  email: string;
  full_name: string;
  role: Role;
  status: "invited" | "active" | "suspended";
  card_id: string | null;
  title?: string;
  department_id?: string | null;
  department_name?: string | null;
  invited_at: string;
  invite_sent_at?: string | null;
  can_resend_at?: string | null;
  joined_at: string | null;
  /** Whether this employee shares their new contacts with the company (null for owners and admins). Only the employee can change it. */
  share_contacts?: boolean | null;
  /** The extra access an owner or admin ticked for this employee (empty for everyone else). */
  permissions?: AccessFlag[];
}

/** The caller's own place in a company: the employee's "share my new contacts with the company" switch. */
export interface MyMembership {
  member_id: string;
  role: Role;
  can_share_contacts: boolean;
  share_contacts: boolean;
  share_contacts_changed_at: string | null;
}

export type LeadStatus = "new" | "contacted" | "qualified" | "won" | "lost";
export interface Lead {
  id: string;
  card_id: string | null;
  card_name: string;
  name: string;
  email: string;
  phone: string;
  company: string;
  note: string;
  /** exchange, meeting_request, scanned_card, event, or an older link, qr, nfc, email. */
  source: string;
  /** Event mode: hot, warm or follow_up (empty when none). */
  tag?: string;
  event_name?: string;
  /** How the contact is organised: a category ("Potential client"), the industry, what they want, and when to follow up (ISO date-time). */
  category?: string;
  industry?: string;
  interest?: string;
  requirements?: string;
  follow_up_at?: string | null;
  /** The BENCH card this contact was saved from, when it came from a profile. */
  saved_card_id?: string | null;
  /** Where we met: a place typed by the person, a position only when they chose "Use my location", and when. */
  met_place?: string;
  met_lat?: number | null;
  met_lng?: number | null;
  met_at?: string;
  channel?: string;
  meeting_times?: string[];
  status: LeadStatus;
  /** The colleague the lead was given to (company workspaces). */
  assignee?: { id: string; name: string; email: string } | null;
  assigned_at?: string | null;
  consented_at?: string | null;
  note_count?: number;
  /** The card holder shared this contact with the company (their switch was on when it arrived). */
  shared_with_company?: boolean;
  created_at: string;
}

export interface Totals {
  views: number;
  unique_visitors: number;
  scans: number;
  taps: number;
  saves: number;
  leads: number;
  link_clicks: number;
}

/** One country of the analytics overview. Only `country` and `count` (views) are certain; an older API leaves the rest out. */
export interface CountryRow {
  country: string;
  count: number;
  unique_visitors?: number;
  scans?: number;
  taps?: number;
  saves?: number;
  link_clicks?: number;
  /** Views of the previous window; null when it had none. */
  prev_count?: number | null;
  sources?: { key: string; count: number }[];
  devices?: { key: string; count: number }[];
}

export interface Analytics {
  /** False for a personal card without the Full analytics extra: the detail lists are empty. Older answers leave it out. */
  full?: boolean;
  totals: Totals;
  prev_totals: Totals;
  series: { date: string; views: number; saves: number; leads: number; link_clicks?: number }[];
  period?: { from: string; to: string; days: number; prev_from: string; tz: string; group?: string };
  sources: { key: "nfc" | "qr" | "link" | "email" | "embed" | "other"; count: number }[];
  locations: CountryRow[];
  /** Visits without a known country (older answers leave it out). */
  locations_unknown?: { count: number; unique_visitors: number; scans: number; taps: number; saves: number; link_clicks: number };
  devices: { key: "ios" | "android" | "desktop" | "other"; count: number }[];
  hours: number[];
  /** Views by weekday (Monday first) and hour: 7 rows of 24. Zeros without full analytics; older answers may leave it out. */
  heatmap?: number[][];
  top_buttons: { kind: string; count: number }[];
  /** Contacts waiting for a follow-up (with a date, not won or lost). Older answers leave it out. */
  follow_ups?: { pending: number; overdue: number; today: number };
  /** How the period's contacts moved through the stages: each stage counts the contacts that reached it or went past it. */
  funnel?: { total: number; lost: number; stages: { key: "new" | "contacted" | "qualified" | "won"; count: number; rate: number }[] };
  cards: { card_id: string; name: string; views: number; saves: number; leads: number; leads_visible?: boolean }[];
}

// ---- public card page

export interface PublicCardData {
  name: string;
  title: string;
  company: string;
  address: string;
  bio?: string;
  photo_url: string | null;
  cover_url?: string | null;
  items: { kind: ItemKind; value: string; label: string; icon?: ItemIcon | null }[];
  save_contact: boolean;
  features?: PublicFeatures;
  /** Language of the page: a fixed one, or "auto" (the visitor's own). */
  language?: "en" | "ar" | "auto";
  /** Search engines may list this page (the card's owner turned it on). */
  seo_indexable?: boolean;
  design: Design;
  /** The company design pack to draw in place of the normal design, or null. */
  pack?: CardPackInfo | null;
  /** The company's own face, when the card's design names one (company cards only). */
  custom_face?: import("@/lib/library/custom/types").CustomFaceData | null;
  footer: boolean;
  /** Company cards only (see "Company branding" in the API contract). */
  brand: (BrandLook & { company_name: string; verified_domain?: string | null }) | null;
  /** A personal card whose owner proved their e-mail address and chose to show it. Never set on company cards. */
  owner_verified?: boolean;
  public_url: string;
  /** Which "Add to Wallet" buttons work on this server for this card. */
  wallet?: { apple: boolean; google: boolean };
  vcard_url: string;
  qr_url: string;
}

export type PublicCardResponse =
  | {
      state: "live";
      canonical: string;
      card: PublicCardData;
      og: { title: string; description: string; image_url: string | null };
    }
  | { state: "paused"; company_name: string | null; message: string }
  | { state: "suspended"; company_name: string | null; website: string | null; message: string };

export type EventType = "view" | "tap" | "save" | "link_click";
export type EventSource = "nfc" | "qr" | "link" | "email" | "embed";

// ---- company operations

export type FieldPermission = "free" | "approval" | "locked";
export type ButtonPermissions = { add: FieldPermission; edit: FieldPermission; remove: FieldPermission };
export interface MandatoryButton {
  kind: ItemKind;
  value: string;
  label: string;
}

/** What an employee may do on their card, as the card payload tells the editor. */
/** What the menu shows for orders and bookings, and the extras a person may add. */
export interface CommerceAccess {
  orders: boolean;
  bookings: boolean;
  extras: ExtraKind[];
  /** The person runs a restaurant or cafe card: the kitchen board shows, with the cards it is for. */
  restaurant?: boolean;
  restaurant_cards?: { id: string; name: string }[];
}

/** The extras that can go under a card. */
export type ExtraKind = "video" | "products" | "hours" | "booking" | "team" | "gallery" | "event" | "map";
export const EXTRA_KINDS: readonly ExtraKind[] = ["video", "products", "hours", "booking", "team", "gallery", "event", "map"];
export type ExtrasMode = "all" | "some" | "none";

export interface FieldAccess {
  name: FieldPermission;
  title: FieldPermission;
  photo: FieldPermission;
  company: FieldPermission;
  address: FieldPermission;
  /** The short bio follows the address rule; the API may leave it out. */
  bio?: FieldPermission;
  /** The web address, the card features (exchange form) and the contact-file options: free or locked. */
  slug: FieldPermission;
  features: FieldPermission;
  vcard: FieldPermission;
  buttons: ButtonPermissions;
  allowed_kinds: ItemKind[] | null;
  banned_domains: string[];
  mandatory_buttons: MandatoryButton[];
  /** The extras (video, shop, hours ...) this person may add to their card. The API may leave it out for older answers: everything is then allowed. */
  extras?: ExtraKind[];
}

export interface PendingChange {
  id: string;
  field: string;
  created_at: string;
}

/** The company rules, as stored. */
export interface FieldRules {
  name: FieldPermission;
  title: FieldPermission;
  photo: FieldPermission;
  company: FieldPermission;
  address: FieldPermission;
  /** Settings an employee may change: "free" or "locked" ("approval" acts as locked). */
  slug: FieldPermission;
  features: FieldPermission;
  vcard: FieldPermission;
  button_add: FieldPermission;
  button_edit: FieldPermission;
  button_remove: FieldPermission;
  allowed_kinds: ItemKind[] | null;
  banned_domains: string[];
  mandatory_buttons: MandatoryButton[];
  /** What employees may add under their cards: everything, only the kinds in extra_kinds, or nothing. */
  extras: ExtrasMode;
  extra_kinds: ExtraKind[];
}

export type ChangeStatus = "pending" | "approved" | "rejected" | "withdrawn" | "superseded";
export interface PersonRef {
  id: string;
  full_name: string;
  email: string;
}
export interface ChangeRequest {
  id: string;
  card_id: string;
  card_name: string;
  field: "name" | "title" | "company" | "address" | "bio" | "photo" | "buttons";
  old: unknown;
  new: unknown;
  status: ChangeStatus;
  requested_by: PersonRef | null;
  decided_by: PersonRef | null;
  decided_at: string | null;
  reason: string;
  created_at: string;
}

export interface DepartmentDesign {
  face?: number;
  colour?: number;
  below?: number;
  intro?: number;
  font?: string;
  size?: number;
}
export interface Department {
  id: string;
  name: string;
  design: DepartmentDesign;
  items: MandatoryButton[];
  mandatory_items: MandatoryButton[];
  member_count: number;
  created_at: string;
}

/** Who a design template is for: nobody yet (only saved), every member, or the members of one department. */
export type TemplateAudience = "none" | "company" | "department";
/** The part of a design a template holds and locks (the photo switch is not part of it). */
export type TemplateDesign = Pick<Design, "face" | "custom_face" | "colour" | "below" | "intro" | "top" | "font" | "size" | "brand_colors" | "foot">;
export interface DesignTemplate {
  id: string;
  name: string;
  design: TemplateDesign;
  audience: TemplateAudience;
  department: { id: string; name: string } | null;
  locked: boolean;
  /** How many cards it is for now (null while it has no audience). */
  members: number | null;
  created_at: string;
  updated_at: string;
}
export interface TemplateBody {
  name?: string;
  design?: Partial<TemplateDesign>;
  from_card_id?: string;
  audience?: TemplateAudience;
  department_id?: string | null;
  locked?: boolean;
}

export interface AuditEvent {
  id: string;
  action: string;
  label: string;
  actor: { id: string | null; full_name: string; email: string } | null;
  target_type: string;
  target_id: string;
  target_label: string;
  details: Record<string, unknown>;
  created_at: string;
}
export interface AuditPage {
  count: number;
  page: number;
  pages: number;
  page_size: number;
  results: AuditEvent[];
  actors: { id: string; full_name: string; email: string }[];
  actions: { key: string; label: string }[];
}

export interface BulkItemResult {
  id: string;
  name: string;
  ok: boolean;
  reason: string | null;
  code: string | null;
}
export interface BulkResult {
  action: string;
  total: number;
  ok: number;
  failed: number;
  results: BulkItemResult[];
}

export interface DirectoryEntry {
  code: string;
  name: string;
  title: string;
  department: string | null;
  photo_url: string | null;
  url: string;
}
export interface DirectoryPage {
  company: {
    name: string;
    slug: string;
    website: string | null;
    logo_url: string | null;
    symbol_url: string | null;
    palette: BrandPalette | null;
    logo_display: string;
    show_company_name: boolean;
    /** The company's proven e-mail domain, or null. */
    verified_domain?: string | null;
    /** Where the directory lives: the company's own domain once verified, else the Bench /d/<slug> address. */
    url?: string | null;
  };
  total: number;
  count: number;
  page: number;
  pages: number;
  page_size: number;
  departments: { id: string; name: string; count: number }[];
  results: DirectoryEntry[];
}
