import { HttpError, httpClient, parseUsd, type HttpClient } from "@taskora/shared";
import type { PayoutNotice, PayoutProvider, PayoutResult, PayoutStatus } from "../types.js";

export interface PayPalConfig {
  clientId?: string;
  clientSecret?: string;
  webhookId?: string;
  live: boolean;
}

interface PayPalItem {
  payout_item_id?: string;
  transaction_id?: string;
  transaction_status?: string;
  payout_item_fee?: { value?: string; currency?: string };
  payout_item?: { sender_item_id?: string };
  errors?: { name?: string; message?: string };
}

/**
 * RETURNED, BLOCKED, CANCELED et REFUNDED restituent les fonds : ce sont des
 * échecs. UNCLAIMED et ONHOLD restent en cours, l'argent peut encore être reçu.
 */
function mapStatus(status: string | undefined): PayoutStatus {
  switch (status) {
    case "SUCCESS":
      return "SUCCEEDED";
    case "FAILED":
    case "DENIED":
    case "RETURNED":
    case "BLOCKED":
    case "REFUNDED":
    case "REVERSED":
    case "CANCELED":
      return "FAILED";
    case "PENDING":
    case "PROCESSING":
    case "UNCLAIMED":
    case "ONHOLD":
    case "NEW":
      return "SENT";
    default:
      return "UNKNOWN";
  }
}

function readItem(item: PayPalItem, batchId: string | undefined): PayoutResult {
  const fee = item.payout_item_fee;
  return {
    status: mapStatus(item.transaction_status),
    providerRef: batchId,
    errorCode: item.errors?.name,
    errorMessage: item.errors?.message,
    costMicros: fee?.value && fee.currency === "USD" ? parseUsd(fee.value) : undefined,
    raw: { payout_item_id: item.payout_item_id, transaction_id: item.transaction_id, transaction_status: item.transaction_status },
  };
}

export function createPayPal(config: PayPalConfig, http: HttpClient = httpClient): PayoutProvider {
  const base = config.live ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
  let token: { value: string; expiresAt: number } | null = null;

  async function authorization(): Promise<Record<string, string>> {
    if (!token || token.expiresAt < Date.now()) {
      const basic = Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64");
      const { data } = await http<{ access_token: string; expires_in: number }>(`${base}/v1/oauth2/token`, {
        method: "POST",
        headers: { authorization: `Basic ${basic}` },
        form: { grant_type: "client_credentials" },
      });
      token = { value: data.access_token, expiresAt: Date.now() + (data.expires_in - 120) * 1000 };
    }
    return { authorization: `Bearer ${token.value}` };
  }

  const provider: PayoutProvider = {
    key: "paypal",
    name: "PayPal Payouts",
    automatic: true,
    documentation: "verified",
    isConfigured: () => Boolean(config.clientId && config.clientSecret),
    supports: (type) => type === "EMAIL_PAYPAL",

    async send(request) {
      let headers: Record<string, string>;
      try {
        headers = await authorization();
      } catch (error) {
        // Aucun ordre n'est parti : l'échec est certain et peut être retenté.
        return { status: "FAILED", errorCode: "AUTH", errorMessage: error instanceof Error ? error.message : String(error) };
      }
      try {
        const { data } = await http<{ batch_header?: { payout_batch_id?: string; batch_status?: string } }>(`${base}/v1/payments/payouts`, {
          method: "POST",
          headers: { ...headers, "paypal-request-id": request.idempotencyKey },
          json: {
            // PayPal refuse un sender_batch_id déjà employé : second rempart
            // contre le double paiement, après l'index unique en base.
            sender_batch_header: { sender_batch_id: request.idempotencyKey, email_subject: "Taskora" },
            items: [
              {
                recipient_type: "EMAIL",
                amount: { value: request.amount, currency: request.currency },
                receiver: request.destination,
                note: `Taskora ${request.reference}`,
                sender_item_id: request.reference,
              },
            ],
          },
          timeoutMs: 30_000,
        });
        const batchId = data.batch_header?.payout_batch_id;
        return batchId ? { status: "SENT", providerRef: batchId, raw: data.batch_header } : { status: "UNKNOWN", raw: data };
      } catch (error) {
        if (error instanceof HttpError) {
          const body = error.body as { name?: string; message?: string } | null;
          if (error.ambiguous || error.status === 409) return { status: "UNKNOWN", errorCode: body?.name, errorMessage: error.message };
          return { status: "FAILED", errorCode: body?.name ?? String(error.status), errorMessage: body?.message ?? error.message, raw: body };
        }
        return { status: "UNKNOWN", errorMessage: String(error) };
      }
    },

    async check(lookup) {
      if (!lookup.providerRef) return { status: "UNKNOWN", errorMessage: "Référence PayPal inconnue : vérifier dans le tableau de bord PayPal" };
      const { data } = await http<{ batch_header?: { batch_status?: string }; items?: PayPalItem[] }>(
        `${base}/v1/payments/payouts/${encodeURIComponent(lookup.providerRef)}`,
        { headers: await authorization(), retries: 2 },
      );
      const item = data.items?.[0];
      if (item) return readItem(item, lookup.providerRef);
      return { status: data.batch_header?.batch_status === "DENIED" ? "FAILED" : "SENT", providerRef: lookup.providerRef };
    },

    async readWebhook({ headers, rawBody }) {
      if (!config.webhookId) return { valid: false, notice: null };
      const event = JSON.parse(rawBody) as { id?: string; event_type?: string; resource?: PayPalItem & { payout_batch_id?: string } };
      const { data } = await http<{ verification_status?: string }>(`${base}/v1/notifications/verify-webhook-signature`, {
        method: "POST",
        headers: await authorization(),
        json: {
          auth_algo: headers["paypal-auth-algo"],
          cert_url: headers["paypal-cert-url"],
          transmission_id: headers["paypal-transmission-id"],
          transmission_sig: headers["paypal-transmission-sig"],
          transmission_time: headers["paypal-transmission-time"],
          webhook_id: config.webhookId,
          webhook_event: event,
        },
      });
      if (data.verification_status !== "SUCCESS") return { valid: false, notice: null };
      if (!event.id || !event.event_type?.startsWith("PAYMENT.PAYOUTS-ITEM.") || !event.resource) return { valid: true, notice: null };
      const notice: PayoutNotice = { ...readItem(event.resource, event.resource.payout_batch_id), eventId: event.id };
      return { valid: true, notice };
    },
  };
  return provider;
}
