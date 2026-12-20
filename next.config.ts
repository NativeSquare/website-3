import type { NextConfig } from "next";

/* PostHog passe par notre propre domaine. Servi depuis son domaine a lui, le
   script se fait bloquer par les bloqueurs de pub, tres repandus chez les
   dirigeants sur ordinateur de bureau — c'est-a-dire exactement notre cible.
   Le chemin est volontairement opaque : les bloqueurs interceptent /analytics
   et /posthog. Doc : https://posthog.com/docs/advanced/proxy/nextjs */
const RELAIS = "/nsr";

const nextConfig: NextConfig = {
  /* Les pages par niche ont ete fusionnees le 17/09 : la video ne nomme plus de
     metier. Les liens deja envoyes continuent de marcher. */
  async redirects() {
    return [
      { source: "/before-our-call/:niche", destination: "/before-our-call", permanent: true },
    ];
  },
  async rewrites() {
    /* Le serveur du systeme client vit dans Convex ; on le sert sous notre
       domaine. /api/lead est deja pris par le site : ses leads a lui passent par
       /api/client-lead. */
    /* L'adresse HTTP de Convex se deduit de l'adresse du client : meme
       deploiement, .site au lieu de .cloud. */
    const convex =
      process.env.NEXT_PUBLIC_CONVEX_SITE_URL ??
      process.env.NEXT_PUBLIC_CONVEX_URL?.replace(/\.convex\.cloud\/?$/, ".convex.site");
    const api = convex
      ? [
          ...["accounts", "drive", "invite", "launch", "meta", "onboarding", "payments", "push", "review", "stripe", "stripe-webhook"].map(
            (nom) => ({ source: `/api/${nom}`, destination: `${convex}/leadengine/api/${nom}` }),
          ),
          { source: "/api/client-lead", destination: `${convex}/leadengine/api/lead` },
        ]
      : [];
    /* Les liens que le serveur fabrique sont sous /app, que la page fourre-tout
       /app/[[...chemin]] attraperait avant une reecriture ordinaire. */
    const sousApp = convex
      ? ["lead", "stripe-webhook", "launch"].map((nom) => ({ source: `/app/api/${nom}`, destination: `${convex}/leadengine/api/${nom}` }))
      : [];
    return {
      beforeFiles: sousApp,
      afterFiles: [
      ...api,
      {
        source: `${RELAIS}/static/:path*`,
        destination: "https://eu-assets.i.posthog.com/static/:path*",
      },
      {
        source: `${RELAIS}/array/:path*`,
        destination: "https://eu-assets.i.posthog.com/array/:path*",
      },
      {
        source: `${RELAIS}/:path*`,
        destination: "https://eu.i.posthog.com/:path*",
      },
      ],
    };
  },
  /* Exige par le relais : sans ca, Next ajoute une redirection qui casse
     l'ingestion. */
  skipTrailingSlashRedirect: true,
  /* Les PDF des propositions sont lus par une route : a embarquer sur Vercel. */
  outputFileTracingIncludes: {
    "/api/proposal/[code]/[doc]": ["./documents/proposals/**/*"],
  },
  images: {
    qualities: [75, 90],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "picsum.photos",
      },
      {
        protocol: "https",
        hostname: "cdn.jsdelivr.net",
      },
    ],
  },
};

export default nextConfig;
