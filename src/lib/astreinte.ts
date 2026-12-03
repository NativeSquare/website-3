/**
 * L'appel d'astreinte au nouveau lead (03/12/2026) : qui sonne, ce que GHL dit de
 * l'appel, et la demande envoyee a Smith.ai. Logique pure, sans reseau
 * (l'orchestration est dans convex/astreinte.ts).
 */
import { alexandreDeGarde, dansPlage, telephoneUS } from "./relance";

export type Astreinte = "setter" | "alexandre" | null;

export type ReglagesAstreinte = {
  setter: { fuseau: string; debut: number; fin: number; jours: number[] };
  /* Heures de Paris. */
  alexandre: { debut: number; fin: number };
};

/* Pendant les heures de la setter, elle ; sinon Alexandre s'il est de garde ;
   sinon personne, et le lead part directement chez Smith.ai. */
export function quiEstDastreinte(ts: number, r: ReglagesAstreinte): Astreinte {
  const s = r.setter;
  if (dansPlage(ts, s.fuseau, s.debut, s.fin, s.jours)) return "setter";
  return alexandreDeGarde(ts, r.alexandre.debut, r.alexandre.fin) ? "alexandre" : null;
}

export type MessageGhl = {
  messageType?: string;
  source?: string;
  direction?: string;
  status?: string | null;
  dateAdded?: string;
  meta?: { call?: { status?: string; duration?: number } };
};

export type EtatAppel = "joint" | "pas_joint" | "en_cours" | "absent";

const ECHECS = new Set(["failed", "no-answer", "busy", "canceled"]);

/**
 * Ce que dit GHL de l'appel lance par le workflow depuis `depuis`. Releve sur les
 * deux appels reels du 03/12/2026 :
 *  - personne ne repond (ou la messagerie decroche) : status « canceled »,
 *    meta.call.status « failed » ;
 *  - la touche a ete pressee : meta.call.status « completed ». Le status de tete
 *    passe alors par « failed » puis « voicemail » selon ce que fait le LEAD, il
 *    ne dit donc rien de la personne d'astreinte : meta.call.status passe d'abord.
 */
export function etatAppel(messages: MessageGhl[], depuis: number): EtatAppel {
  const appels = messages.filter(
    (m) =>
      m.messageType === "TYPE_CAMPAIGN_CALL" &&
      m.source === "workflow" &&
      m.direction === "outbound" &&
      Date.parse(m.dateAdded ?? "") >= depuis - 10_000,
  );
  if (appels.length === 0) return "absent";
  if (appels.some((m) => m.meta?.call?.status === "completed")) return "joint";
  if (appels.some((m) => ECHECS.has(m.meta?.call?.status ?? "") || m.status === "canceled")) {
    return "pas_joint";
  }
  return "en_cours";
}

export type LeadPourSmith = {
  prenom: string;
  nom?: string;
  email: string;
  telephone?: string;
  role?: string;
  capacite?: string;
  chiffreAffaires?: string;
};

/* Champs de l'API « Outbound Call Request » de Smith.ai :
   https://docs.smith.ai/article/snw2akcaik-outbound-api-fields
   reason 2 = prise de rendez-vous ; availability 1 = 24 h/24 ; cadence_unit 1 =
   minutes. Deux tentatives a une minute, jamais de message vocal. */
export function demandeSmith(lead: LeadPourSmith, resumeA: string) {
  const consigne =
    "New HVAC lead from our Meta ad, call right now. Follow the NativeSquare call instructions. " +
    "Never leave a voicemail. " +
    `Owner: ${lead.role === "Owner" ? "yes" : "unknown"}. ` +
    `Jobs per month: ${lead.capacite ?? "unknown"}. ` +
    `Monthly revenue: ${lead.chiffreAffaires ?? "unknown"}.`;
  return {
    first_name: lead.prenom,
    last_name: lead.nom ?? "",
    email: lead.email,
    callback_number: telephoneUS(lead.telephone) ?? "",
    reason: 2,
    availability: 1,
    cadence_unit: 1,
    cadence_amount: 1,
    attempts: 2,
    action_required: consigne.slice(0, 500),
    action_fallback: "No answer: do not leave a voicemail and do not text. Send us the summary.",
    send_summary_to: resumeA.slice(0, 200),
  };
}
