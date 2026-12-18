"use client";

import { useCallback, useSyncExternalStore } from "react";
import { THEME_KEY as KEY } from "./theme-script";

export type ThemeChoice = "light" | "dark" | "system";

function apply(choice: ThemeChoice): void {
  const dark = choice === "dark" || (choice === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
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
    apply(choice);
    window.dispatchEvent(new Event("taskora:theme"));
  }, []);
  return { theme, resolved, setTheme };
}
