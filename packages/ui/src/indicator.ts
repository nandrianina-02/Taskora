"use client";

import { useLayoutEffect, type RefObject } from "react";

type Box = { x: number; y: number; w: number; h: number };

/*
 * Dernière position connue de chaque indicateur. Un écran qui porte ses
 * propres onglets est remonté à chaque navigation : sans cette mémoire, le
 * filet apparaîtrait sous le nouvel onglet au lieu d'y glisser depuis l'ancien.
 */
const memory = new Map<string, Box>();

function place(bar: HTMLElement, box: Box, mode: "underline" | "pill", animate: boolean) {
  bar.style.transition = animate ? "" : "none";
  bar.style.opacity = "1";
  if (mode === "underline") {
    // Barre d'un pixel étirée : seule la transformation change, jamais la largeur.
    bar.style.transform = `translate3d(${box.x}px, 0, 0) scaleX(${box.w})`;
  } else {
    bar.style.width = `${box.w}px`;
    bar.style.height = `${box.h}px`;
    bar.style.transform = `translate3d(${box.x}px, ${box.y}px, 0)`;
  }
}

/**
 * Barre d'onglets plus large que l'écran (mobile) : l'onglet actif est ramené
 * dans la partie visible, sinon on ne voit pas où l'on est. Seul le
 * défilement horizontal de la barre bouge, jamais la page.
 */
function bringIntoView(root: HTMLElement, target: HTMLElement, animate: boolean) {
  // Le premier ancêtre qui défile vraiment : une liste qui déborde sans défilement propre ne compte pas.
  const scrolls = (element: HTMLElement) => element.scrollWidth > element.clientWidth && /auto|scroll/.test(getComputedStyle(element).overflowX);
  let scroller: HTMLElement | null = root;
  while (scroller && !scrolls(scroller)) scroller = scroller.parentElement === document.body ? null : scroller.parentElement;
  if (!scroller) return;
  const box = target.getBoundingClientRect();
  const frame = scroller.getBoundingClientRect();
  const margin = 24;
  let delta = 0;
  if (box.left < frame.left + margin) delta = box.left - frame.left - margin;
  else if (box.right > frame.right - margin) delta = box.right - frame.right + margin;
  if (!delta) return;
  const smooth = animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  scroller.scrollBy({ left: delta, behavior: smooth ? "smooth" : "auto" });
}

/** Écritures DOM regroupées ici : l'effet ne fait que mesurer et décider. */
function hide(bar: HTMLElement) {
  bar.style.opacity = "0";
}
function markReady(root: HTMLElement, bar: HTMLElement) {
  bar.dataset.placed = "1";
  root.dataset.indicator = "ready";
}

/**
 * Fait glisser un indicateur (filet sous l'onglet, ou pastille derrière le
 * choix) jusqu'à l'élément actif du conteneur, repéré par aria-current ou
 * aria-pressed. Le style est écrit directement sur l'indicateur : la mesure
 * se fait après le rendu, sans second rendu React.
 *
 * Le conteneur doit être positionné (relative) : les mesures sont prises
 * par rapport à lui, défilement horizontal compris. Tant que la mesure n'a
 * pas eu lieu, le conteneur ne porte pas data-indicator="ready" et
 * l'onglet actif garde son propre soulignement : rien ne manque au premier
 * affichage ni sans JavaScript.
 */
export function useActiveIndicator({
  container,
  indicator,
  active,
  mode = "underline",
  memoryKey,
}: {
  container: RefObject<HTMLElement | null>;
  indicator: RefObject<HTMLElement | null>;
  /** Valeur qui change avec l'onglet actif : déclenche le glissement. */
  active: unknown;
  mode?: "underline" | "pill";
  /** Identifiant stable de la navigation, pour glisser même après un remontage. */
  memoryKey?: string;
}) {
  useLayoutEffect(() => {
    const root = container.current;
    const bar = indicator.current;
    if (!root || !bar) return;
    const activeElement = () => root.querySelector<HTMLElement>('[aria-current="page"], [aria-pressed="true"]');
    const measure = (): Box | null => {
      const target = activeElement();
      return target ? { x: target.offsetLeft, y: target.offsetTop, w: target.offsetWidth, h: target.offsetHeight } : null;
    };
    const update = (animate: boolean) => {
      const box = measure();
      if (!box) {
        hide(bar);
        return;
      }
      place(bar, box, mode, animate);
      if (memoryKey) memory.set(memoryKey, box);
    };
    const first = bar.dataset.placed !== "1";
    const previous = memoryKey ? memory.get(memoryKey) : undefined;
    if (first && previous) {
      // Départ de l'ancienne position, puis glissement après un recalcul de mise en page.
      place(bar, previous, mode, false);
      void bar.offsetWidth;
      update(true);
    } else {
      update(!first);
    }
    markReady(root, bar);
    const target = activeElement();
    if (target) bringIntoView(root, target, !first);
    // Changement de taille (police chargée, fenêtre redimensionnée) : on suit sans animer.
    let skip = true;
    const observer = new ResizeObserver(() => {
      if (skip) {
        skip = false;
        return;
      }
      update(false);
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [container, indicator, active, mode, memoryKey]);
}
