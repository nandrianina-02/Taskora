"use client";

import type { OfferStart } from "@/lib/api-types";

/**
 * Ouvre la mission du partenaire dans un nouvel onglet. L'onglet est créé
 * pendant le clic, avant la réponse de l'API : ouvert après coup, il serait
 * bloqué par le navigateur comme une fenêtre surgissante.
 * Renvoie le résultat du démarrage, avec `opened` à faux si l'onglet a été refusé.
 */
export async function launchInNewTab(start: () => Promise<OfferStart | undefined>): Promise<(OfferStart & { opened: boolean }) | undefined> {
  const tab = window.open("about:blank", "_blank");
  let result: OfferStart | undefined;
  try {
    result = await start();
  } finally {
    if (!result?.url || result.method === "INTERNAL") tab?.close();
  }
  if (!result) return undefined;
  if (result.url && result.method !== "INTERNAL" && tab) {
    // Le partenaire n'a pas à piloter l'onglet de Taskora.
    tab.opener = null;
    tab.location.href = result.url;
    return { ...result, opened: true };
  }
  return { ...result, opened: false };
}
