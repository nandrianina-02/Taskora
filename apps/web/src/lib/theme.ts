"use client";

import { useCallback, useSyncExternalStore } from "react";
import { THEME_KEY as KEY } from "./theme-script";

export type ThemeChoice = "light" | "dark" | "system";

let settle: number | undefined;

function apply(choice: ThemeChoice, fade = false): void {
  const root = document.documentElement;
  const dark = choice === "dark" || (choice === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  // Fondu limité au geste de l'utilisateur : la classe est retirée aussitôt la
  // bascule faite, pour ne pas ralentir les survols ordinaires (styles.css).
  if (fade && root.classList.contains("dark") !== dark) {
    root.classList.add("theme-switching");
    window.clearTimeout(settle);
    settle = window.setTimeout(() => root.classList.remove("theme-switching"), 260);
  }
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
}

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onSystem = () => {
    if ((localStorage.getItem(KEY) ?? "system") === "system") apply("system");
    onChange();
  };
  media.addEventListener("change", onSystem);
  window.addEventListener("storage", onChange);
  window.addEventListener("taskora:theme", onChange);
  return () => {
    media.removeEventListener("change", onSystem);
    window.removeEventListener("storage", onChange);
    window.removeEventListener("taskora:theme", onChange);
  };
}

export function useTheme(): { theme: ThemeChoice; resolved: "light" | "dark"; setTheme: (choice: ThemeChoice) => void } {
  const theme = useSyncExternalStore(subscribe, () => (localStorage.getItem(KEY) as ThemeChoice | null) ?? "system", (): ThemeChoice => "system");
  const resolved = useSyncExternalStore(
    subscribe,
    (): "light" | "dark" => (document.documentElement.classList.contains("dark") ? "dark" : "light"),
    (): "light" | "dark" => "light",
  );
  const setTheme = useCallback((choice: ThemeChoice) => {
    localStorage.setItem(KEY, choice);
    apply(choice, true);
    window.dispatchEvent(new Event("taskora:theme"));
  }, []);
  return { theme, resolved, setTheme };
}
