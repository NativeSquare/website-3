/* Les tables du systeme client (template LeadEngine 0.3.2, portees de Supabase).

   Source : app/supabase/schema.sql et migrations 0001 a 0018 du template. Les
   noms de champs sont gardes tels quels pour que le front et launch.py se
   portent sans traduction, et pour comparer avec les mises a jour du template.
   Les tables sont prefixees `le` : le site a deja `leads` et `rendezvous`.

   Ce que Postgres faisait et que les fonctions doivent refaire :
   - valeurs par defaut (les champs sont obligatoires ici) ;
   - unicite (slug, jetons, stripe_ref...) : verifier dans la mutation via l'index ;
   - suppression en cascade ;
   - `updated_at` ;
   - les droits par client (RLS) ;
   - les vues account_stats et account_page_stats, et les fusions launch_merge /
     campaign_launch_merge.

   Les dates restent des chaines ISO, comme le renvoyait Supabase. Les montants
   gardent leurs noms d'origine (_gbp, _pence) et contiendront des dollars et des
   cents. */
import { defineTable } from "convex/server";
import { v, type Validator } from "convex/values";

/** Colonne SQL nullable : absente, null ou remplie. */
function nul<T extends Validator<unknown, "required", string>>(valeur: T) {
  return v.optional(v.union(valeur, v.null()));
}

const texte = v.string();
const nombre = v.number();
const bool = v.boolean();
const date = v.string();
const json = v.any();

const compte = v.id("leAccounts");
const membreEquipe = v.id("leTeamMembers");
const campagne = v.id("leCampaigns");

const rolePlateforme = v.union(v.literal("owner"), v.literal("ops"), v.literal("setter"));
const roleEquipe = v.union(v.literal("owner"), v.literal("manager"), v.literal("front_desk"), v.literal("coach"));
const etatPub = v.union(v.literal("active"), v.literal("paused"), v.literal("ended"));
const source = texte; // meta_ad, instagram, website, google, walk_in, referral, other

export const leadengineTables = {
  /* Une ligne par personne qui s'est connectee. Son e-mail verifie vit dans le
     composant authEmail ; son role vit dans leTeamMembers. */
  leVersions: defineTable({ compte: v.string(), table: v.string(), n: v.number() }).index("by_compte_table", ["compte", "table"]),
  leUsers: defineTable({}),

  /* ---------- Clients ---------- */

  leAccounts: defineTable({
    slug: texte,
    name: texte,
    status: v.union(
      v.literal("onboarding"),
      v.literal("trial"),
      v.literal("trial_ended"),
      v.literal("paid"),
      v.literal("paused"),
      v.literal("churned"),
    ),
    category: nul(texte),
    trade: nul(texte),
    area: nul(texte),
    website: nul(texte),
    contact_name: nul(texte),
    contact_email: nul(texte),
    contact_phone: nul(texte),
    whatsapp_number: nul(texte),
    brand: json,
    profile: json,
    meta: json,
    drive: json,
    billing: json,
    launch: json,
    ghl: json,
    plan: nul(texte),
    owner_id: nul(membreEquipe),
    onboarding_token: texte,
    review_token: nul(texte),
    webhook_secret: texte,
    go_live_at: nul(date),
    trial_starts_at: nul(date),
    trial_ends_at: nul(date),
    paid_from: nul(date),
    churned_at: nul(date),
    churn_reason: nul(texte),
    mrr_gbp: nombre,
    stripe_customer_id: nul(texte),
    next_review_at: nul(date),
    health: nul(v.union(v.literal("great"), v.literal("good"), v.literal("watch"), v.literal("risk"))),
    health_override: nul(json),
    target_cpl_gbp: nul(nombre),
    crm_url: nul(texte),
    archived_at: nul(date),
    archived_by: nul(texte),
    is_demo: bool,
    is_test: bool,
    created_at: date,
    updated_at: date,
  })
    .index("by_slug", ["slug"])
    .index("by_status", ["status"])
    .index("by_onboarding_token", ["onboarding_token"])
    .index("by_review_token", ["review_token"])
    .index("by_webhook_secret", ["webhook_secret"])
    .index("by_stripe_customer_id", ["stripe_customer_id"]),

  leAccountSettings: defineTable({
    account_id: compte,
    whatsapp_number: texte,
    notify_new_lead: bool,
    notify_booking_reminder: bool,
    notify_no_show: bool,
    reminder_minutes: nombre,
    last_ad_sync: nul(date),
  }).index("by_account_id", ["account_id"]),

  /* Jamais renvoyee au navigateur. */
  leAccountSecrets: defineTable({
    account_id: compte,
    ghl_pit: nul(texte),
    updated_at: date,
  }).index("by_account_id", ["account_id"]),

  leAccountNotes: defineTable({
    account_id: compte,
    author_id: nul(texte),
    kind: v.union(
      v.literal("note"),
      v.literal("call"),
      v.literal("whatsapp"),
      v.literal("email"),
      v.literal("review"),
      v.literal("status"),
      v.literal("system"),
    ),
    body: texte,
    pinned: bool,
    created_at: date,
  }).index("by_account_id_and_created_at", ["account_id", "created_at"]),

  leAccountPages: defineTable({
    account_id: compte,
    name: texte,
    url: texte,
    kind: v.union(
      v.literal("test-drive"),
      v.literal("lead-form"),
      v.literal("qualifier"),
      v.literal("article"),
      v.literal("booking"),
      v.literal("other"),
    ),
    status: v.union(v.literal("draft"), v.literal("live"), v.literal("off")),
    notes: nul(texte),
    created_at: date,
    updated_at: date,
  }).index("by_account_id", ["account_id"]),

  /* ---------- Equipe et acces ---------- */

  /* account_id vide = equipe de l'agence (platform_role rempli), sinon la
     personne appartient a ce client. auth_user_id est rempli a la premiere
     connexion (convex/leadengine/users.ts). E-mails toujours en minuscules. */
  leTeamMembers: defineTable({
    name: texte,
    role: roleEquipe,
    colour: texte,
    email: nul(texte),
    phone: nul(texte),
    avatar_url: nul(texte),
    auth_user_id: nul(v.id("leUsers")),
    active: bool,
    account_id: nul(compte),
    platform_role: nul(rolePlateforme),
    created_at: date,
  })
    .index("by_auth_user_id", ["auth_user_id"])
    .index("by_email", ["email"])
    .index("by_account_id", ["account_id"])
    .index("by_platform_role", ["platform_role"]),

  leInvites: defineTable({
    email: texte,
    account_id: nul(compte),
    platform_role: nul(rolePlateforme),
    role: roleEquipe,
    name: nul(texte),
    token: texte,
    invited_by: nul(texte),
    accepted_at: nul(date),
    created_at: date,
  })
    .index("by_token", ["token"])
    .index("by_email", ["email"])
    .index("by_account_id", ["account_id"]),

  lePushSubscriptions: defineTable({
    account_id: compte,
    endpoint: texte,
    keys: json,
    team_member_id: nul(membreEquipe),
    user_agent: nul(texte),
    created_at: date,
  })
    .index("by_endpoint", ["endpoint"])
    .index("by_account_id", ["account_id"]),

  /* ---------- Onboarding ---------- */

  leOnboardingTemplate: defineTable({
    key: texte,
    title: texte,
    side: v.union(v.literal("client"), v.literal("team")),
    sort: nombre,
    hint: nul(texte),
    active: bool,
    updated_at: date,
  })
    .index("by_key", ["key"])
    .index("by_sort", ["sort"]),

  leOnboardingSteps: defineTable({
    account_id: compte,
    key: texte,
    title: texte,
    side: v.union(v.literal("client"), v.literal("team")),
    sort: nombre,
    status: v.union(v.literal("todo"), v.literal("done"), v.literal("skipped")),
    hint: nul(texte),
    due_at: nul(date),
    completed_at: nul(date),
    completed_by: nul(texte),
    data: json,
  }).index("by_account_id_and_key", ["account_id", "key"]),

  /* ---------- Leads et rendez-vous des clients ---------- */

  leLeads: defineTable({
    account_id: compte,
    name: texte,
    email: nul(texte),
    phone: nul(texte),
    source,
    ad_id: nul(texte), // id Meta de la pub
    campaign_id: nul(campagne),
    status: v.union(
      v.literal("new"),
      v.literal("contacted"),
      v.literal("booked"),
      v.literal("rescheduled"),
      v.literal("no_show"),
      v.literal("attended"),
      v.literal("offer_made"),
      v.literal("follow_up"),
      v.literal("joined"),
      v.literal("intro_offer"),
      v.literal("credits"),
      v.literal("not_now"),
      v.literal("ghosted"),
      v.literal("lost"),
      v.literal("unqualified"),
    ),
    owner_id: nul(membreEquipe),
    interest: nul(texte),
    value_gbp: nombre,
    joined_at: nul(date),
    lost_at: nul(date),
    member_id: nul(v.id("leMembers")),
    meta: nul(json),
    created_at: date,
    updated_at: date,
  })
    .index("by_account_id_and_created_at", ["account_id", "created_at"])
    .index("by_account_id_and_phone", ["account_id", "phone"])
    .index("by_account_id_and_email", ["account_id", "email"])
    .index("by_ad_id", ["ad_id"])
    .index("by_campaign_id", ["campaign_id"]),

  leNotes: defineTable({
    account_id: compte,
    lead_id: v.id("leLeads"),
    author_id: nul(membreEquipe),
    kind: v.union(v.literal("note"), v.literal("status"), v.literal("owner"), v.literal("system")),
    body: texte,
    created_at: date,
  })
    .index("by_lead_id_and_created_at", ["lead_id", "created_at"])
    .index("by_account_id_and_created_at", ["account_id", "created_at"]),

  leBookings: defineTable({
    account_id: compte,
    lead_id: v.id("leLeads"),
    type: v.union(v.literal("free_class"), v.literal("tour"), v.literal("pt_consult"), v.literal("phone_call")),
    class_name: nul(texte),
    at: date,
    duration_min: nombre,
    coach_id: nul(membreEquipe),
    status: v.union(v.literal("scheduled"), v.literal("attended"), v.literal("no_show"), v.literal("cancelled")),
    reminded_at: nul(date),
    no_show_nudged_at: nul(date),
    created_at: date,
  })
    .index("by_account_id_and_at", ["account_id", "at"])
    .index("by_lead_id", ["lead_id"])
    .index("by_status_and_at", ["status", "at"]),

  /* Les clients signes par nos clients. */
  leMembers: defineTable({
    account_id: compte,
    lead_id: nul(v.id("leLeads")),
    name: texte,
    email: nul(texte),
    phone: nul(texte),
    plan_id: texte,
    mrr_gbp: nombre,
    one_off_gbp: nombre,
    status: v.union(v.literal("active"), v.literal("paused"), v.literal("cancelled")),
    started_at: date,
    cancelled_at: nul(date),
    ad_id: nul(texte),
    source,
    owner_id: nul(membreEquipe),
    last_visit_at: nul(date),
    visits_30d: nombre,
    created_at: date,
  })
    .index("by_account_id_and_started_at", ["account_id", "started_at"])
    .index("by_lead_id", ["lead_id"]),

  leServices: defineTable({
    account_id: compte,
    slug: texte,
    name: texte,
    kind: v.union(v.literal("membership"), v.literal("intro"), v.literal("credits")),
    monthly: nombre,
    one_off: nombre,
    weeks: nul(nombre),
    sort: nombre,
    created_at: date,
  }).index("by_account_id_and_sort", ["account_id", "sort"]),

  /* ---------- Publicite Meta ---------- */

  leMetaCampaigns: defineTable({
    meta_id: texte,
    account_id: compte,
    name: texte,
    status: etatPub,
    own_status: nul(texte),
    effective_status: nul(texte),
    objective: nul(texte),
    bid_strategy: nul(texte),
    daily_budget_pence: nul(nombre),
    lifetime_budget_pence: nul(nombre),
    budget_remaining_pence: nul(nombre),
    start_time: nul(date),
    stop_time: nul(date),
    created_time: nul(date),
    updated_time: nul(date),
    updated_at: date,
  })
    .index("by_meta_id", ["meta_id"])
    .index("by_account_id", ["account_id"]),

  leMetaAdsets: defineTable({
    meta_id: texte,
    account_id: compte,
    campaign_id: texte, // id Meta de la campagne
    name: texte,
    status: etatPub,
    own_status: nul(texte),
    effective_status: nul(texte),
    optimization_goal: nul(texte),
    billing_event: nul(texte),
    bid_strategy: nul(texte),
    daily_budget_pence: nul(nombre),
    lifetime_budget_pence: nul(nombre),
    start_time: nul(date),
    end_time: nul(date),
    targeting: nul(json),
    created_time: nul(date),
    updated_time: nul(date),
    updated_at: date,
  })
    .index("by_meta_id", ["meta_id"])
    .index("by_account_id", ["account_id"])
    .index("by_campaign_id", ["campaign_id"]),

  leAds: defineTable({
    meta_id: texte,
    account_id: compte,
    name: texte,
    campaign: texte,
    adset: texte,
    campaign_id: nul(texte),
    adset_id: nul(texte),
    status: etatPub,
    own_status: nul(texte),
    effective_status: nul(texte),
    objective: texte,
    thumbnail_url: nul(texte),
    swatch: texte,
    hook: texte,
    started_at: date,
    updated_at: date,
  })
    .index("by_meta_id", ["meta_id"])
    .index("by_account_id", ["account_id"])
    .index("by_campaign_id", ["campaign_id"])
    .index("by_adset_id", ["adset_id"]),

  /* Une pub, un jour. */
  leAdInsightsDaily: defineTable({
    account_id: compte,
    ad_id: texte, // id Meta
    date: texte, // AAAA-MM-JJ
    spend: nombre,
    impressions: nombre,
    clicks: nombre,
    leads: nombre,
    extra: json,
  })
    .index("by_ad_id_and_date", ["ad_id", "date"])
    .index("by_account_id_and_date", ["account_id", "date"])
    .index("by_date", ["date"]),

  /* ---------- Production : campagnes, creas, bibliotheque ---------- */

  leCampaigns: defineTable({
    account_id: compte,
    name: texte,
    slug: texte,
    is_primary: bool,
    status: v.union(v.literal("in_build"), v.literal("live"), v.literal("paused"), v.literal("archived")),
    addons: v.array(v.union(v.literal("whatsapp"), v.literal("scheduling"))),
    launch: json,
    meta_campaign_id: nul(texte),
    scheduling_url: nul(texte),
    template_id: nul(v.id("leTemplates")),
    created_at: date,
    updated_at: date,
  })
    .index("by_account_id_and_slug", ["account_id", "slug"])
    .index("by_account_id_and_is_primary", ["account_id", "is_primary"])
    .index("by_template_id", ["template_id"]),

  leCreatives: defineTable({
    account_id: compte,
    campaign_id: nul(campagne),
    template_id: nul(v.id("leTemplates")),
    kind: v.union(v.literal("static"), v.literal("video")),
    name: texte,
    format: nul(texte),
    width: nul(nombre),
    height: nul(nombre),
    duration_s: nul(nombre),
    drive_file_id: nul(texte),
    drive_folder: v.union(v.literal("output"), v.literal("approved")),
    thumb: nul(texte),
    headline: nul(texte),
    status: v.union(v.literal("draft"), v.literal("approved"), v.literal("rejected"), v.literal("published")),
    meta: json,
    notes: nul(texte),
    sent_to_client_at: nul(date),
    client_status: nul(v.union(v.literal("approved"), v.literal("changes"))),
    client_feedback: nul(texte),
    client_reviewed_at: nul(date),
    client_reviewed_by: nul(texte),
    created_by: nul(texte),
    created_at: date,
    updated_at: date,
  })
    .index("by_account_id_and_created_at", ["account_id", "created_at"])
    .index("by_account_id_and_drive_file_id", ["account_id", "drive_file_id"])
    .index("by_campaign_id", ["campaign_id"])
    .index("by_template_id", ["template_id"]),

  leAdVariations: defineTable({
    account_id: compte,
    campaign_id: nul(campagne),
    parent_ad_id: texte, // id Meta
    parent_creative_id: nul(v.id("leCreatives")),
    headline: texte,
    body: texte,
    creative_brief: texte,
    status: v.union(v.literal("draft"), v.literal("approved"), v.literal("live"), v.literal("results")),
    linked_ad_id: nul(texte),
    steer: nul(texte),
    created_by: nul(texte),
    created_by_name: nul(texte),
    created_at: date,
    updated_at: date,
  })
    .index("by_account_id", ["account_id"])
    .index("by_parent_ad_id", ["parent_ad_id"])
    .index("by_campaign_id", ["campaign_id"]),

  leTemplates: defineTable({
    kind: v.union(
      v.literal("landing"),
      v.literal("video"),
      v.literal("static"),
      v.literal("copy"),
      v.literal("other"),
    ),
    name: texte,
    summary: nul(texte),
    tags: v.array(texte),
    status: v.union(v.literal("active"), v.literal("retired")),
    spec: json,
    source: nul(texte),
    preview: nul(texte),
    preview_url: nul(texte),
    drive_folder_id: nul(texte),
    drive_url: nul(texte),
    from_account_id: nul(compte),
    from_campaign_id: nul(campagne),
    from_creative_id: nul(v.id("leCreatives")),
    notes: nul(texte),
    verdict: nul(texte),
    retired_at: nul(date),
    retired_by: nul(texte),
    created_by: nul(texte),
    created_by_name: nul(texte),
    created_at: date,
    updated_at: date,
  }).index("by_kind_and_status_and_name", ["kind", "status", "name"]),

  /* ---------- Argent ---------- */

  leStripeEvents: defineTable({
    event_id: texte,
    type: texte,
    account_id: nul(compte),
    received_at: date,
  }).index("by_event_id", ["event_id"]),

  /* `kind` suit le template (essai, abonnement). Le paiement au rendez-vous
     ajoutera les siens a l'etape 7. */
  lePayments: defineTable({
    account_id: compte,
    kind: v.union(v.literal("trial"), v.literal("subscription"), v.literal("one_off"), v.literal("refund")),
    status: v.union(v.literal("paid"), v.literal("failed"), v.literal("pending"), v.literal("refunded")),
    amount_pence: nombre,
    currency: texte,
    description: nul(texte),
    method: v.union(v.literal("stripe"), v.literal("bank"), v.literal("cash"), v.literal("other")),
    paid_at: date,
    period_start: nul(date),
    period_end: nul(date),
    stripe_ref: nul(texte),
    stripe_customer_id: nul(texte),
    recorded_by: nul(texte),
    raw: nul(json),
    created_at: date,
  })
    .index("by_account_id_and_paid_at", ["account_id", "paid_at"])
    .index("by_stripe_ref", ["stripe_ref"])
    .index("by_paid_at", ["paid_at"]),

  lePaymentsUnmatched: defineTable({
    stripe_ref: texte,
    charge_id: nul(texte),
    amount_pence: nombre,
    currency: texte,
    description: nul(texte),
    payer_email: nul(texte),
    payer_name: nul(texte),
    stripe_customer_id: nul(texte),
    paid_at: date,
    refunded: bool,
    dismissed_at: nul(date),
    raw: nul(json),
    created_at: date,
  })
    .index("by_stripe_ref", ["stripe_ref"])
    .index("by_paid_at", ["paid_at"]),

  /* ---------- CRM de l'agence (ses propres prospects) ---------- */

  leProspects: defineTable({
    name: texte,
    contact_name: nul(texte),
    email: nul(texte),
    phone: nul(texte),
    trade: nul(texte),
    area: nul(texte),
    website: nul(texte),
    source: texte,
    status: v.union(
      v.literal("new"),
      v.literal("contacted"),
      v.literal("call_booked"),
      v.literal("no_show"),
      v.literal("pitched"),
      v.literal("follow_up"),
      v.literal("won"),
      v.literal("not_now"),
      v.literal("lost"),
    ),
    owner_id: nul(membreEquipe),
    value_gbp: nombre,
    call_at: nul(date),
    next_action: nul(texte),
    next_at: nul(date),
    won_at: nul(date),
    lost_at: nul(date),
    account_id: nul(compte),
    ghl_contact_id: nul(texte),
    ghl_opportunity_id: nul(texte),
    ghl_stage: nul(texte),
    ghl_synced_at: nul(date),
    notes: nul(texte),
    created_by: nul(texte),
    created_at: date,
    updated_at: date,
  })
    .index("by_status_and_updated_at", ["status", "updated_at"])
    .index("by_email", ["email"])
    .index("by_ghl_opportunity_id", ["ghl_opportunity_id"]),

  leProspectNotes: defineTable({
    prospect_id: v.id("leProspects"),
    author_id: nul(texte),
    kind: v.union(v.literal("note"), v.literal("status"), v.literal("system")),
    body: texte,
    created_at: date,
  }).index("by_prospect_id_and_created_at", ["prospect_id", "created_at"]),

  /* ---------- Fonctionnement ---------- */

  lePlatformSettings: defineTable({
    key: texte,
    value: json,
    updated_at: date,
  }).index("by_key", ["key"]),

  leSops: defineTable({
    title: texte,
    category: texte,
    summary: nul(texte),
    url: nul(texte),
    created_by: nul(texte),
    created_at: date,
    updated_at: date,
  }).index("by_category_and_title", ["category", "title"]),

  leAuditLog: defineTable({
    account_id: nul(compte),
    actor_id: nul(texte),
    actor_email: nul(texte),
    action: texte,
    entity: nul(texte),
    entity_id: nul(texte),
    data: nul(json),
    at: date,
  }).index("by_account_id_and_at", ["account_id", "at"]),

  leChangeLog: defineTable({
    account_id: nul(compte),
    created_by: nul(texte),
    created_by_name: nul(texte),
    created_at: date,
    kind: texte, // copy_edit, creative_approved, launch, pause, note, landing
    entity: nul(texte),
    before_val: nul(texte),
    after_val: nul(texte),
    why: nul(texte),
  }).index("by_account_id_and_created_at", ["account_id", "created_at"]),

  leSnoozes: defineTable({
    user_id: texte,
    item_key: texte,
    until: date,
  }).index("by_user_id_and_item_key", ["user_id", "item_key"]),
};
