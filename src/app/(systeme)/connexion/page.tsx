"use client";

/* Page de connexion provisoire : l'ecran definitif vient avec l'etape 5. */
import { useSendEmailMagicLink, useSignInWithEmailMagicLink } from "@convex-dev/auth/methods/email-magic-link/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useQuery } from "convex/react";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { api } from "../../../../convex/_generated/api";

const bouton = "rounded-lg bg-foreground px-4 py-2 text-background disabled:opacity-50";

export default function Page() {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 px-6">
      <Suspense>
        <Ecran />
      </Suspense>
    </main>
  );
}

function Ecran() {
  const code = useSearchParams().get("code");
  const { isLoading, isAuthenticated } = useConvexAuth();

  if (isAuthenticated) return <Connecte />;
  if (code) return <Lien code={code} />;
  if (isLoading) return <p>Loading…</p>;
  return <Demande />;
}

function Demande() {
  const { sendMagicLink, pending } = useSendEmailMagicLink(api.auth);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await sendMagicLink({ email });
        setMessage(r.success ? "Check your inbox and open the link in this browser." : "That did not work. Try again in a few minutes.");
      }}
    >
      <h1 className="text-2xl">Sign in</h1>
      <input
        type="email"
        required
        aria-label="Email"
        placeholder="you@company.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="rounded-lg border border-border px-3 py-2"
      />
      <button type="submit" className={bouton} disabled={pending}>
        Email me a sign-in link
      </button>
      {message && <p role="status">{message}</p>}
    </form>
  );
}

function Lien({ code }: { code: string }) {
  const etat = useSignInWithEmailMagicLink(api.auth, { emailCode: code });
  if (etat.status !== "error") return <p>Signing you in…</p>;
  return (
    <p role="alert">
      This link did not work. It lasts 10 minutes, works once, and only in the browser that asked for it.{" "}
      <a href="/connexion" className="underline">
        Ask for a new one
      </a>
      .
    </p>
  );
}

function Connecte() {
  const moi = useQuery(api.leadengine.users.moi);
  const { signOut } = useAuthActions();
  if (moi === undefined) return <p>Loading…</p>;
  if (moi) window.location.replace("/app");
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl">{moi ? `Signed in as ${moi.name}` : "No access"}</h1>
      {moi && <p>{moi.platform_role ? `Agency team (${moi.platform_role})` : "Client account"}</p>}
      <button type="button" className={bouton} onClick={() => void signOut()}>
        Sign out
      </button>
    </div>
  );
}
