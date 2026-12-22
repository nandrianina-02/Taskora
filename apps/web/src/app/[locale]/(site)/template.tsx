import type { ReactNode } from "react";

/**
 * Remonté à chaque navigation (contrairement au layout) : la page qui arrive
 * entre en fondu, sans toucher à l'en-tête ni à la navigation qui restent.
 */
export default function Template({ children }: { children: ReactNode }) {
  return <div className="animate-page">{children}</div>;
}
