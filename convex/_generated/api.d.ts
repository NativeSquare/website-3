/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as appels from "../appels.js";
import type * as astreinte from "../astreinte.js";
import type * as auth from "../auth.js";
import type * as cadence from "../cadence.js";
import type * as calendly from "../calendly.js";
import type * as crons from "../crons.js";
import type * as envoi from "../envoi.js";
import type * as ghl from "../ghl.js";
import type * as http from "../http.js";
import type * as leadengine_acces from "../leadengine/acces.js";
import type * as leadengine_client from "../leadengine/client.js";
import type * as leadengine_courrielJournal from "../leadengine/courrielJournal.js";
import type * as leadengine_db from "../leadengine/db.js";
import type * as leadengine_noms from "../leadengine/noms.js";
import type * as leadengine_routes from "../leadengine/routes.js";
import type * as leadengine_serveur from "../leadengine/serveur.js";
import type * as leadengine_tables from "../leadengine/tables.js";
import type * as leadengine_users from "../leadengine/users.js";
import type * as leads from "../leads.js";
import type * as meta from "../meta.js";
import type * as notifications from "../notifications.js";
import type * as quo from "../quo.js";
import type * as relance from "../relance.js";
import type * as rendezvous from "../rendezvous.js";
import type * as sequence from "../sequence.js";
import type * as sms from "../sms.js";
import type * as visites from "../visites.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  appels: typeof appels;
  astreinte: typeof astreinte;
  auth: typeof auth;
  cadence: typeof cadence;
  calendly: typeof calendly;
  crons: typeof crons;
  envoi: typeof envoi;
  ghl: typeof ghl;
  http: typeof http;
  "leadengine/acces": typeof leadengine_acces;
  "leadengine/client": typeof leadengine_client;
  "leadengine/courrielJournal": typeof leadengine_courrielJournal;
  "leadengine/db": typeof leadengine_db;
  "leadengine/noms": typeof leadengine_noms;
  "leadengine/routes": typeof leadengine_routes;
  "leadengine/serveur": typeof leadengine_serveur;
  "leadengine/tables": typeof leadengine_tables;
  "leadengine/users": typeof leadengine_users;
  leads: typeof leads;
  meta: typeof meta;
  notifications: typeof notifications;
  quo: typeof quo;
  relance: typeof relance;
  rendezvous: typeof rendezvous;
  sequence: typeof sequence;
  sms: typeof sms;
  visites: typeof visites;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authEmail: import("@convex-dev/auth/components/email/_generated/component.js").ComponentApi<"authEmail">;
  resend: import("@convex-dev/resend/_generated/component.js").ComponentApi<"resend">;
};
