"use client";

import { useEffect } from "react";

declare global {
  interface Window {
    __taskoraReveal?: boolean;
  }
}

const SELECTOR = "[data-reveal]:not([data-revealed])";

/**
 * Déclenche les animations d'un bloc data-reveal quand il entre dans
 * l'écran, une seule fois (voir REVEAL_SCRIPT et styles.css).
 *
 * Monté une fois pour tout le site, dans le layout racine : les écrans de
 * l'espace membre et de l'administration chargent leurs données après
 * l'affichage, et la navigation côté client remplace le contenu sans
 * recharger la page. Un MutationObserver confie donc à l'IntersectionObserver
 * chaque bloc qui apparaît, au lieu de ne voir que ceux du premier rendu.
 */
export function RevealOnScroll() {
  useEffect(() => {
    window.__taskoraReveal = true;
    if (!("IntersectionObserver" in window) || !("MutationObserver" in window)) {
      // Sans observateur, rien ne doit rester en attente : tout s'affiche.
      document.documentElement.classList.remove("js");
      return;
    }
    const seen = new WeakSet<Element>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.setAttribute("data-revealed", "");
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    const track = (element: Element) => {
      if (seen.has(element)) return;
      seen.add(element);
      observer.observe(element);
    };
    document.querySelectorAll(SELECTOR).forEach(track);
    const mutations = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches(SELECTOR)) track(node);
          node.querySelectorAll(SELECTOR).forEach(track);
        }
      }
    });
    mutations.observe(document.body, { childList: true, subtree: true });
    return () => {
      mutations.disconnect();
      observer.disconnect();
    };
  }, []);
  return null;
}
