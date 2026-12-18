import * as Sentry from "@sentry/node";
import type { Config } from "./config.js";

let enabled = false;

/**
 * Suivi des erreurs (CDC 18.1, 27). Sans SENTRY_DSN, rien n'est envoyé : les
 * erreurs restent dans les journaux. Aucune donnée personnelle n'est jointe.
 */
export function initMonitoring(config: Config, service: string): void {
  if (!config.SENTRY_DSN || enabled) return;
  Sentry.init({
    dsn: config.SENTRY_DSN,
    environment: config.APP_ENV,
    serverName: service,
    // Ni identité, ni cookies, ni en-têtes, ni corps : seulement la pile d'appels.
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    tracesSampleRate: 0,
    beforeSend(event) {
      // Corps, cookies et en-têtes peuvent contenir des secrets ou des destinations de paiement.
      if (event.request) {
        delete event.request.data;
        delete event.request.cookies;
        delete event.request.headers;
        delete event.request.query_string;
      }
      delete event.user;
      return event;
    },
  });
  enabled = true;
}

export function captureError(error: unknown, tags: Record<string, string> = {}): void {
  if (enabled) Sentry.captureException(error, { tags });
}

export async function flushMonitoring(): Promise<void> {
  if (enabled) await Sentry.flush(2_000);
}
