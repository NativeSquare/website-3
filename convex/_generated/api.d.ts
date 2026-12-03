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
import type * as cadence from "../cadence.js";
import type * as calendly from "../calendly.js";
import type * as crons from "../crons.js";
import type * as envoi from "../envoi.js";
import type * as ghl from "../ghl.js";
import type * as http from "../http.js";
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
  cadence: typeof cadence;
  calendly: typeof calendly;
  crons: typeof crons;
  envoi: typeof envoi;
  ghl: typeof ghl;
  http: typeof http;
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

export declare const components: {};
