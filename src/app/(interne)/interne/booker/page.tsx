import type { Metadata } from "next";
import { acces } from "../../../lib/interne";
import Booker from "./Booker";
import Entrer from "./Entrer";

/* La page qu'on ouvre pendant un appel, en deux etapes : on choisit le prospect dans
   la base et on confirme son fuseau, puis on choisit l'heure, affichee dans le
   fuseau du PROSPECT. La reservation part chez Cal.com et la sequence post-booking
   se programme. L'adresse n'a plus besoin d'un identifiant de setter : les heures
   ne dependent plus de celui qui reserve.

   Doctrine : atlas/agence/mentorat-angelo/assets-precall/sequence-post-booking.md */

export const metadata: Metadata = {
  title: "Booking · internal",
  robots: { index: false, follow: false },
};

export default async function BookerPage() {
  if (!(await acces())) return <Entrer />;
  return <Booker />;
}
