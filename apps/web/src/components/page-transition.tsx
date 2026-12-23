import { ViewTransition, type ReactNode } from "react";

/**
 * Enveloppe de chaque gabarit de page. Le gabarit est remonté à chaque
 * navigation, contrairement au layout : la vue qui part s'efface (classe
 * « page » dans styles.css) et celle qui arrive entre en fondu. L'en-tête
 * et la navigation, hors de cette vue, ne bougent pas.
 *
 * `default="none"` : un simple rafraîchissement ou un filtre qui change
 * l'adresse ne rejoue rien, seule une vraie navigation anime. Sans prise en
 * charge des transitions de vue par le navigateur, animate-page assure seul
 * l'entrée ; le retour arrière du navigateur, lui, n'en déclenche pas (React
 * préserve ainsi la position de défilement).
 */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="page" exit="page" default="none">
      <div className="animate-page">{children}</div>
    </ViewTransition>
  );
}
