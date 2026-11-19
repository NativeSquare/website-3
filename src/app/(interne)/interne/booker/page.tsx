import type { Metadata } from "next";
import { acces } from "../../../lib/interne";
import { trouverSetter } from "../../../lib/setters";
import Booker from "./Booker";
import Entrer from "./Entrer";

/* La page qu'on ouvre pendant un appel : on remplit la fiche, on voit les
   creneaux dans le fuseau du lead et dans le sien, on relit ce qui partira, et
   on confirme. La reservation part chez Cal.com et la sequence post-booking se
   programme.

   Sans parametre, la page est celle d'Alexandre (ses heures sont celles de
   Paris). Avec ?setter=<id>, elle affiche les heures dans le fuseau de la
   setter (la liste est dans lib/setters.ts). Un id inconnu n'ouvre pas la page :
   retomber en silence sur Paris, c'est exactement l'erreur a eviter.

   Doctrine : atlas/agence/mentorat-angelo/assets-precall/sequence-post-booking.md */

export const metadata: Metadata = {
  title: "Booking · internal",
  robots: { index: false, follow: false },
};

export default async function BookerPage({
  searchParams,
}: {
  searchParams: Promise<{ setter?: string }>;
}) {
  if (!(await acces())) return <Entrer />;

  const { setter: id } = await searchParams;
  if (!id) return <Booker setter={null} />;

  const setter = trouverSetter(id);
  if (!setter) {
    return (
      <div className="bk-entrer">
        <form>
          <h1>Invalid link</h1>
          <p>This booking link is not valid. Ask for a new one.</p>
        </form>
      </div>
    );
  }
  return <Booker setter={{ nom: setter.nom, fuseau: setter.fuseau }} />;
}
