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
 *
 * data-revealed est posé hors de React, parfois avant que la partie de page
 * concernée ait fini de s'hydrater : chaque élément data-reveal porte donc
 * suppressHydrationWarning, comme la classe de thème sur <html>.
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
    /*
     * Bas de page : un bloc logé dans la dernière bande de l'écran n'entre
     * jamais dans la zone d'observation, réduite de 8 % en bas, si la page ne
     * peut plus défiler. Arrivé en bas, tout ce qui attend encore s'affiche.
     */
    let frame = 0;
    const atBottom = () => {
      frame = 0;
      if (window.scrollY + window.innerHeight < document.documentElement.scrollHeight - 2) return;
      document.querySelectorAll(SELECTOR).forEach((element) => {
        element.setAttribute("data-revealed", "");
        observer.unobserve(element);
      });
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(atBottom);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
      mutations.disconnect();
      observer.disconnect();
    };
  }, []);
  return null;
}
