'use client';

/* Branche l'application du template sur la session Convex, puis l'affiche. */
import { useSendEmailMagicLink } from '@convex-dev/auth/methods/email-magic-link/react';
import { useAuthActions, useAuthToken } from '@convex-dev/auth/react';
import { useConvex, useConvexAuth, useQuery } from 'convex/react';
import { useEffect } from 'react';
import { api } from '../../../convex/_generated/api';
import App from './App';
import { applyBrandCss } from './lib/brand';
import { brancher, sessionChangee } from './lib/supabase';
import './systeme.css';

export default function Racine() {
  const convex = useConvex();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const jeton = useAuthToken();
  const moi = useQuery(api.leadengine.users.moi);
  const { sendMagicLink } = useSendEmailMagicLink(api.auth);
  const { signOut } = useAuthActions();

  brancher({
    convex,
    session: isAuthenticated ? { access_token: jeton ?? '', user: { id: '', email: moi?.email ?? undefined } } : null,
    envoyerLien: async (email) => (await sendMagicLink({ email })).success,
    deconnecter: () => signOut(),
  });
  const pret = !isLoading && (!isAuthenticated || moi !== undefined);
  useEffect(() => { applyBrandCss(); }, []);
  useEffect(() => { if (pret) sessionChangee(); }, [pret, isAuthenticated]);

  return <div className="systeme">{pret && <App />}</div>;
}
