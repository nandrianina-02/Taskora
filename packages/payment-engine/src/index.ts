import { createHmac, timingSafeEqual } from "node:crypto";
import type { HttpClient } from "@taskora/shared";
import { createAirtel, type AirtelConfig } from "./providers/airtel.js";
import { createPayPal, type PayPalConfig } from "./providers/paypal.js";
import type { PayoutProvider } from "./types.js";

export * from "./types.js";
export { createAirtel, createPayPal };

/**
 * Solution de secours exigée par le CDC 10.6 : un agent effectue le virement
 * hors de la plateforme, puis en saisit la référence. C'est aussi le mode de
 * lancement de MVola et d'Orange Money, dont aucun décaissement par API n'est
 * documenté publiquement.
 */
export const manualProvider: PayoutProvider = {
  key: "manual",
  name: "Traitement manuel",
  automatic: false,
  documentation: "internal",
  isConfigured: () => true,
  supports: () => true,
  send: async () => ({ status: "SENT" }),
  check: async () => ({ status: "SENT" }),
};

/**
 * Prestataire factice, hors production uniquement. Le dernier caractère de la
 * destination choisit le scénario, pour éprouver chaque issue possible.
 */
export function createSandboxProvider(secret: string): PayoutProvider {
  const outcomes = new Map<string, "SUCCEEDED" | "FAILED">();
  return {
    key: "sandbox",
    name: "Bac à sable",
    automatic: true,
    documentation: "internal",
    isConfigured: () => true,
    supports: () => true,
    async send(request) {
      const last = request.destination.replace(/@.*/, "").slice(-1);
      const providerRef = `SBX-${request.idempotencyKey.slice(-12)}`;
      if (last === "1") return { status: "FAILED", errorCode: "REFUSED", errorMessage: "Compte destinataire refusé", providerRef };
      if (last === "2") {
        outcomes.set(request.idempotencyKey, "SUCCEEDED");
        return { status: "UNKNOWN", errorMessage: "Délai dépassé" };
      }
      if (last === "3") {
        outcomes.set(request.idempotencyKey, "SUCCEEDED");
        return { status: "SENT", providerRef };
      }
      return { status: "SUCCEEDED", providerRef, costMicros: 50_000n };
    },
    async check(lookup) {
      const outcome = outcomes.get(lookup.idempotencyKey);
      return outcome ? { status: outcome, providerRef: lookup.providerRef ?? `SBX-${lookup.idempotencyKey.slice(-12)}`, costMicros: 50_000n } : { status: "UNKNOWN" };
    },
    async readWebhook({ headers, rawBody }) {
      const expected = Buffer.from(createHmac("sha256", secret).update(rawBody).digest("hex"));
      const received = Buffer.from(headers["x-sandbox-signature"] ?? "");
      if (expected.length !== received.length || !timingSafeEqual(expected, received)) return { valid: false, notice: null };
      const body = JSON.parse(rawBody) as { eventId: string; idempotencyKey: string; status: "SUCCEEDED" | "FAILED"; providerRef?: string };
      return { valid: true, notice: { eventId: body.eventId, idempotencyKey: body.idempotencyKey, status: body.status, providerRef: body.providerRef } };
    },
  };
}

export interface PaymentConfig {
  paypal: PayPalConfig;
  airtel: AirtelConfig;
  sandboxSecret?: string;
  http?: HttpClient;
}

export interface ProviderRegistry {
  get(key: string): PayoutProvider;
  list(): PayoutProvider[];
}

export function createProviderRegistry(config: PaymentConfig): ProviderRegistry {
  const providers = new Map<string, PayoutProvider>(
    [manualProvider, createPayPal(config.paypal, config.http), createAirtel(config.airtel, config.http)].map((provider) => [provider.key, provider]),
  );
  if (config.sandboxSecret) providers.set("sandbox", createSandboxProvider(config.sandboxSecret));
  return {
    get(key) {
      const provider = providers.get(key);
      if (!provider) throw new Error(`Prestataire « ${key} » inconnu ou interdit dans cet environnement`);
      return provider;
    },
    list: () => [...providers.values()],
  };
}
