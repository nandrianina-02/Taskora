"use client";

import { useEffect } from "react";

declare global {
  interface Window {
    __taskoraReveal?: boolean;
  }
}

/**
 * Déclenche les animations d'une section data-reveal quand elle entre dans
 * l'écran, une seule fois (voir REVEAL_SCRIPT et styles.css). Monté à chaque
 * affichage de la page, il couvre aussi la navigation côté client.
 */
export function RevealOnScroll() {
  useEffect(() => {
    window.__taskoraReveal = true;
    const sections = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]:not([data-revealed])"));
    const show = (element: Element) => element.setAttribute("data-revealed", "");
    if (!("IntersectionObserver" in window)) {
      sections.forEach(show);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          show(entry.target);
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);
  return null;
}
