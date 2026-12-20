import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

/* Les appels du jour de la setter, dans la page Tasks de GHL (convex/cadence.ts).
   Convex compte en UTC : 7 h a Paris tombe a 6 h UTC l'hiver et a 5 h UTC l'ete, la
   tache est donc lancee aux deux heures et ne travaille que celle qui vaut 7 h a
   Paris. */
crons.cron("taches d'appel de la setter, 7 h Paris", "0 5,6 * * *", internal.cadence.preparerJournee, {});

/* Systeme client : synchro Meta de tous les clients (convex/leadengine/serveur.ts). */
crons.cron("leadengine, synchro Meta", "0 6 * * *", internal.leadengine.serveur.synchroMeta, {});

export default crons;
