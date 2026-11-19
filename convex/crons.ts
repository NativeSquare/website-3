import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

/* Les cartes de la setter dans GHL : le jour et ce qu'il y a a faire aujourd'hui
   (convex/cadence.ts). */
crons.interval("cadence des cartes de la setter", { hours: 1 }, internal.cadence.majCartes, {});

export default crons;
