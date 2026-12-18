import { constants, publicEncrypt } from "node:crypto";
import { HttpError, httpClient, type HttpClient } from "@taskora/shared";
import type { PayoutProvider, PayoutResult, PayoutStatus } from "../types.js";

export interface AirtelConfig {
  clientId?: string;
  clientSecret?: string;
  pin?: string;
  /** Clé publique RSA remise par Airtel, au format PEM, pour chiffrer le code PIN. */
  publicKey?: string;
  country: string;
  live: boolean;
  /** Posée à la main après un virement réel constaté (CDC 11). */
  confirmed: boolean;
}

interface AirtelAnswer {
  data?: { transaction?: { id?: string; reference_id?: string; airtel_money_id?: string; status?: string; message?: string } };
  status?: { success?: boolean; code?: string; message?: string; response_code?: string };
}

/** TS : réussie. TF : échouée. TIP et TA : en cours ou ambiguë. */
function mapStatus(status: string | undefined): PayoutStatus {
  if (status === "TS") return "SUCCEEDED";
  if (status === "TF") return "FAILED";
  if (status === "TIP") return "SENT";
  return "UNKNOWN";
}

/**
 * Décaissement Airtel Money. La documentation officielle exige un compte
 * professionnel : ce connecteur suit le format courant de l'API Airtel Africa,
 * et reste inactif tant que AIRTEL_CONFIRMED ne vaut pas « true ».
 */
export function createAirtel(config: AirtelConfig, http: HttpClient = httpClient): PayoutProvider {
  const base = config.live ? "https://openapi.airtel.africa" : "https://openapiuat.airtel.africa";
  let token: { value: string; expiresAt: number } | null = null;

  async function headers(currency: string): Promise<Record<string, string>> {
    if (!token || token.expiresAt < Date.now()) {
      const { data } = await http<{ access_token: string; expires_in: number | string }>(`${base}/auth/oauth2/token`, {
        method: "POST",
        json: { client_id: config.clientId, client_secret: config.clientSecret, grant_type: "client_credentials" },
      });
      token = { value: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) - 30) * 1000 };
    }
    return { authorization: `Bearer ${token.value}`, "x-country": config.country, "x-currency": currency };
  }

  const read = (data: AirtelAnswer): PayoutResult => {
    const transaction = data.data?.transaction;
    return {
      status: mapStatus(transaction?.status),
      providerRef: transaction?.airtel_money_id ?? transaction?.reference_id,
      errorCode: data.status?.response_code ?? data.status?.code,
      errorMessage: transaction?.message ?? data.status?.message,
      raw: data.status,
    };
  };

  return {
    key: "airtel",
    name: "Airtel Money",
    automatic: true,
    documentation: "contract",
    isConfigured: () => Boolean(config.confirmed && config.clientId && config.clientSecret && config.pin && config.publicKey),
    supports: (type, currency) => type === "PHONE_AIRTEL" && currency === "MGA",

    async send(request) {
      let auth: Record<string, string>;
      let pin: string;
      try {
        auth = await headers(request.currency);
        pin = publicEncrypt({ key: config.publicKey!, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(config.pin!)).toString("base64");
      } catch (error) {
        return { status: "FAILED", errorCode: "AUTH", errorMessage: error instanceof Error ? error.message : String(error) };
      }
      try {
        const { data } = await http<AirtelAnswer>(`${base}/standard/v1/disbursements/`, {
          method: "POST",
          headers: auth,
          json: {
            payee: { msisdn: request.destination.replace("+261", "") },
            reference: request.reference,
            pin,
            transaction: { amount: Number(request.amount), id: request.idempotencyKey },
          },
          timeoutMs: 45_000,
        });
        if (data.status?.success === false && !data.data?.transaction?.status) {
          return { status: "FAILED", errorCode: data.status.response_code ?? data.status.code, errorMessage: data.status.message, raw: data.status };
        }
        return read(data);
      } catch (error) {
        if (error instanceof HttpError && !error.ambiguous) return { status: "FAILED", errorCode: String(error.status), errorMessage: error.message, raw: error.body };
        return { status: "UNKNOWN", errorMessage: error instanceof Error ? error.message : String(error) };
      }
    },

    async check(lookup) {
      const { data } = await http<AirtelAnswer>(`${base}/standard/v1/disbursements/${encodeURIComponent(lookup.idempotencyKey)}`, {
        headers: await headers(lookup.currency),
        retries: 2,
      });
      return read(data);
    },
  };
}
