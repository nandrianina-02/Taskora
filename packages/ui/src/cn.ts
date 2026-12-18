import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Fusionne les classes en laissant la dernière l'emporter (une variante peut surcharger la base). */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

// Écrites en toutes lettres pour que Tailwind les repère dans les sources.
const STAGGER = ["", "stagger-1", "stagger-2", "stagger-3", "stagger-4", "stagger-5", "stagger-6"] as const;

/** Décalage d'entrée d'un élément de liste ; au-delà du sixième, plus d'attente (cascade bornée). */
export function stagger(index: number): string {
  return index < STAGGER.length ? STAGGER[index] : "";
}
