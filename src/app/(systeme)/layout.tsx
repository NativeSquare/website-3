import type { Metadata } from "next";
import { Connexion } from "./Fournisseur";

/* Les pages du systeme client : connectees a Convex, jamais indexees. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function SystemeLayout({ children }: { children: React.ReactNode }) {
  return <Connexion>{children}</Connexion>;
}
