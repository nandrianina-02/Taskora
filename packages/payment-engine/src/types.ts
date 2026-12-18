import type { DestinationType } from "@taskora/shared";

export interface PayoutRequest {
  /** Unique par tentative ; transmis au prestataire quand il sait dédoublonner. */
  idempotencyKey: string;
  reference: string;
  amount: string;
  currency: string;
  destinationType: DestinationType;
  destination: string;
  holderName: string;
}

export interface PayoutLookup {
  idempotencyKey: string;
  providerRef: string | null;
  amount: string;
  currency: string;
}

/**
 * UNKNOWN est un résultat à part entière : une coupure réseau après l'envoi ne
 * dit pas si l'argent est parti. Le traiter comme un échec provoquerait un
 * double paiement (CDC 26, 32).
 */
export type PayoutStatus = "SENT" | "SUCCEEDED" | "FAILED" | "UNKNOWN";

export interface PayoutResult {
  status: PayoutStatus;
  providerRef?: string;
  errorCode?: string;
  errorMessage?: string;
  /** Frais facturés par le prestataire, en micro-dollars. */
  costMicros?: bigint;
  raw?: unknown;
}

export interface PayoutWebhookRequest {
  headers: Record<string, string>;
  rawBody: string;
}

export interface PayoutNotice extends PayoutResult {
  eventId: string;
  /** Retrouve la tentative concernée : clé d'idempotence ou référence prestataire. */
  idempotencyKey?: string;
}

export interface PayoutProvider {
  key: string;
  name: string;
  automatic: boolean;
  documentation: "verified" | "contract" | "internal";
  isConfigured(): boolean;
  supports(type: DestinationType, currency: string): boolean;
  send(request: PayoutRequest): Promise<PayoutResult>;
  check(lookup: PayoutLookup): Promise<PayoutResult>;
  /** Renvoie null si la notification est authentique mais sans objet. */
  readWebhook?(request: PayoutWebhookRequest): Promise<{ valid: boolean; notice: PayoutNotice | null }>;
}
