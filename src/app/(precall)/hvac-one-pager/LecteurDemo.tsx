"use client";

import { useRef, useState } from "react";
import posthog from "posthog-js";

/* Le lecteur de la demo d'appel (1 min 52), le meme que dans le parcours
   (atlas/agence/mentorat-angelo/call-assets/parcours-lead-v3-2026-11-27.html).
   La premiere ecoute est comptee dans PostHog. */

/* Volume releve sur l'enregistrement, comme dans le parcours. */
const PICS = [
  100, 73, 17, 45, 67, 62, 37, 39, 19, 41, 79, 43, 41, 37, 58, 38, 42, 31, 17, 52, 68, 70, 64, 25,
  42, 58, 62, 50, 60, 40, 73, 56, 29, 23, 28, 68, 56, 78, 64, 45, 30, 11, 61, 72, 41, 51, 62, 58,
];
const DUREE_PAR_DEFAUT = 112.8;

const horloge = (t: number) =>
  `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

export default function LecteurDemo({ src }: { src: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const dejaCompte = useRef(false);
  const [joue, setJoue] = useState(false);
  const [temps, setTemps] = useState(0);
  const [duree, setDuree] = useState(DUREE_PAR_DEFAUT);
  const [erreur, setErreur] = useState(false);

  function basculer() {
    const a = audio.current;
    if (!a) return;
    if (!a.paused) {
      a.pause();
      return;
    }
    a.play()
      .then(() => {
        if (dejaCompte.current) return;
        dejaCompte.current = true;
        posthog.capture("one_pager_demo_ecoutee");
      })
      .catch(() => setErreur(true));
  }

  function chercher(e: React.MouseEvent<HTMLDivElement>) {
    const a = audio.current;
    if (!a || !a.duration) return;
    const r = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * a.duration;
    setTemps(a.currentTime);
  }

  const faits = Math.round((temps / duree) * PICS.length);

  return (
    <div className={`hop-player${joue ? " playing" : ""}`}>
      <button
        type="button"
        onClick={basculer}
        aria-label={joue ? "Pause the demo call" : "Play the demo call"}
      >
        {joue ? (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7 5h4v14H7zM13 5h4v14h-4z" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
        )}
      </button>
      <div className="hop-pinfo">
        <div className="hop-ptitle">
          Hear it
          <span>
            {erreur
              ? "Audio unavailable"
              : temps
                ? `${horloge(temps)} / ${horloge(duree)}`
                : horloge(duree)}
          </span>
        </div>
        <div className="hop-wave" onClick={chercher}>
          {PICS.map((h, i) => (
            <i key={i} className={i < faits ? "done" : undefined} style={{ height: `${h}%` }} />
          ))}
        </div>
      </div>
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onPlay={() => setJoue(true)}
        onPause={() => setJoue(false)}
        onEnded={() => {
          setJoue(false);
          setTemps(0);
        }}
        onTimeUpdate={(e) => setTemps(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuree(e.currentTarget.duration || DUREE_PAR_DEFAUT)}
        onError={() => setErreur(true)}
      />
    </div>
  );
}
