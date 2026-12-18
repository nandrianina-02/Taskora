"use client";

import { Toaster } from "@taskora/ui";
import { useEffect, type ReactNode } from "react";
import { useTheme } from "@/lib/theme";

function ThemedToaster() {
  const { resolved } = useTheme();
  return <Toaster theme={resolved} />;
}

/** Enregistre le service worker en production : hors connexion et notifications push (CDC 14, 23). */
function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
  }, []);
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <ThemedToaster />
      <ServiceWorker />
    </>
  );
}
