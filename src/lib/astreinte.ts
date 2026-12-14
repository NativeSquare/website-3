/**
 * L'appel d'astreinte au nouveau lead (03/12/2026) : qui sonne, y a-t-il eu un appel
 * avec le lead, et la demande envoyee a Smith.ai. Logique pure, sans reseau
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

/**
 * Y a-t-il eu un appel avec le lead depuis `depuis` (ms) ? Compte tout appel de la
 * fiche (« TYPE_CALL »), dans un sens ou dans l'autre, repondu ou non : une
 * tentative sans reponse suffit, et un lead qui nous appelle aussi. L'appel du
 * workflow d'astreinte (« TYPE_CAMPAIGN_CALL ») fait sonner la personne de garde,
 * pas le lead : il ne compte pas. Releve sur la fiche de Jason le 14/12/2026 : le
 * workflow (TYPE_CAMPAIGN_CALL) puis l'appel au lead (TYPE_CALL, outbound).
 */
export function aEuUnAppel(messages: MessageGhl[], depuis: number): boolean {
  return messages.some((m) => m.messageType === "TYPE_CALL" && Date.parse(m.dateAdded ?? "") >= depuis);
}

export type LeadPourSmith = {
  prenom: string;
  nom?: string;
  email: string;
  telephone?: string;
};

/* Le champ `action_required`, toujours le meme (demande d'Alexandre, 14/12/2026) :
   aucune info du lead dedans. */
export const ACTION_REQUISE = "Please call as soon as possible and follow outbound call instructions";

/* Champs de l'API « Outbound Call Request » de Smith.ai :
   https://docs.smith.ai/article/snw2akcaik-outbound-api-fields
   reason 2 = prise de rendez-vous ; availability 1 = 24 h/24 ; cadence_unit 1 =
   minutes. Deux tentatives a une minute, jamais de message vocal.
   L'API veut UN objet : une liste repond 400 « Expected a dictionary, but got
   list » (essai du 14/12/2026). */
export function demandeSmith(lead: LeadPourSmith, resumeA: string) {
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
    action_required: ACTION_REQUISE,
    action_fallback: "No answer: do not leave a voicemail and do not text. Send us the summary.",
    send_summary_to: resumeA.slice(0, 200),
  };
}
