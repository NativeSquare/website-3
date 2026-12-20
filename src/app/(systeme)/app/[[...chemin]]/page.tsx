'use client';

import dynamic from 'next/dynamic';

/* L'application lit `window` des son chargement : navigateur seulement. */
const Racine = dynamic(() => import('../../../../leadengine/app/Racine'), { ssr: false });

export default function Page() {
  return <Racine />;
}
