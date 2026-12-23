"use client";

import { useEffect, useState } from "react";

const SEEN_KEY = "taskora-celebrated";
const LEVEL_KEY = "taskora-level";
/** Au-delà, un évènement n'est plus une nouvelle : il ne se célèbre pas, même vu pour la première fois. */
const FRESH_MS = 14 * 24 * 60 * 60 * 1000;

function readSeen(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

/**
 * Vrai une seule fois par évènement et par navigateur : un paiement reçu, une
 * mission validée. La célébration accompagne la nouvelle ; revoir la même
 * page ne la rejoue pas, et un évènement ancien ouvert sur un nouvel appareil
 * n'en déclenche pas non plus.
 *
 * À n'appeler que dans un composant affiché une fois les données chargées,
 * donc dans le navigateur : la lecture du stockage se fait au montage.
 */
export function useCelebrateOnce(key: string | null, at?: string | Date | null): boolean {
  const [fresh] = useState(() => {
    if (!key) return false;
    if (at && Date.now() - new Date(at).getTime() > FRESH_MS) return false;
    return !readSeen().includes(key);
  });
  useEffect(() => {
    if (!key) return;
    try {
      const seen = readSeen();
      if (seen.includes(key)) return;
      // Liste bornée : seuls les derniers évènements comptent.
      localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, key].slice(-100)));
    } catch {
      // Stockage indisponible (navigation privée) : la célébration pourra se rejouer, sans gravité.
    }
  }, [key]);
  return fresh;
}

/**
 * Vrai si le niveau a monté depuis la dernière visite sur ce navigateur. La
 * première visite enregistre le niveau sans rien célébrer : arriver sur un
 * nouvel appareil n'est pas une montée de niveau.
 */
export function useLevelUp(level: number | null): boolean {
  const [up] = useState(() => {
    if (level === null) return false;
    try {
      const stored = localStorage.getItem(LEVEL_KEY);
      return stored !== null && level > Number(stored);
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (level === null) return;
    try {
      localStorage.setItem(LEVEL_KEY, String(level));
    } catch {
      // Sans stockage, pas de comparaison possible : rien n'est célébré.
    }
  }, [level]);
  return up;
}

const BALANCE_KEY = "taskora-balance";

/**
 * Solde vu à la visite précédente, sur ce navigateur et pour ce compte. Le
 * compteur du solde part de cette valeur : il ne défile que si le solde a
 * réellement changé entre-temps, au lieu de repartir de zéro à chaque
 * visite, ce qui mimait un gain qui n'avait pas eu lieu. `gained` est la
 * hausse constatée, zéro à la première visite ou si le solde a baissé.
 */
export function useBalanceSince(account: string | null | undefined, micros: number): { from: number | undefined; gained: number } {
  const key = account ? `${BALANCE_KEY}:${account}` : null;
  const [since] = useState(() => {
    if (!key) return { from: undefined, gained: 0 };
    try {
      const stored = localStorage.getItem(key);
      if (stored === null) return { from: undefined, gained: 0 };
      const previous = Number(stored);
      return { from: previous, gained: Math.max(0, micros - previous) };
    } catch {
      return { from: undefined, gained: 0 };
    }
  });
  useEffect(() => {
    if (!key) return;
    try {
      localStorage.setItem(key, String(micros));
    } catch {
      // Sans stockage, le solde s'affiche simplement sans défiler.
    }
  }, [key, micros]);
  return since;
}
