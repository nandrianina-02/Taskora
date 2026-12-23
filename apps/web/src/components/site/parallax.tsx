"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Décalage vertical léger d'une illustration pendant le défilement : elle
 * glisse un peu moins vite que le texte voisin, ce qui donne de la
 * profondeur sans rien déplacer de lisible. Amplitude bornée à quelques
 * pixels, transform seul, calcul limité aux images visibles et à une fois
 * par image ; rien du tout si l'utilisateur réduit les animations.
 */
export function Parallax({ children, depth = 10, className }: { children: ReactNode; depth?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let visible = false;
    const update = () => {
      frame = 0;
      const box = element.getBoundingClientRect();
      // -1 quand l'image entre par le bas, +1 quand elle sort par le haut.
      const progress = (window.innerHeight / 2 - (box.top + box.height / 2)) / (window.innerHeight / 2 + box.height / 2);
      const offset = Math.max(-1, Math.min(1, progress)) * depth;
      element.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0)`;
    };
    const onScroll = () => {
      if (visible && !frame) frame = requestAnimationFrame(update);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      if (visible) onScroll();
    });
    observer.observe(element);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [depth]);
  return (
    <div ref={ref} className={className} style={{ willChange: "transform" }}>
      {children}
    </div>
  );
}
