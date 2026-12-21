import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { parsePartnerUsd, type CategoryCode } from "@taskora/shared";
import { PostbackFormatError, type AckKind, type Acknowledgement, type AdapterContext, type AdapterSettings, type PostbackRequest } from "./types.js";

/** Comparaison à temps constant : un écart de durée révélerait la signature octet par octet. */
export function safeEqual(received: string, expected: string): boolean {
  const a = Buffer.from(received.toLowerCase());
  const b = Buffer.from(expected.toLowerCase());
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

export const md5 = (value: string) => createHash("md5").update(value, "utf8").digest("hex");
export const sha1 = (value: string) => createHash("sha1").update(value, "utf8").digest("hex");
export const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
export const hmac = (algorithm: "sha1" | "sha256" | "sha512", secret: string, value: string) =>
  createHmac(algorithm, secret).update(value, "utf8").digest("hex");

/**
 * Retire un paramètre d'une URL sans la réencoder. Passer par URLSearchParams
 * changerait « %20 » en « + » et ferait échouer une signature valide.
 */
export function stripParam(rawUrl: string, name: string): { base: string; value: string | null } {
  const mark = rawUrl.indexOf("?");
  if (mark < 0) return { base: rawUrl, value: null };
  const head = rawUrl.slice(0, mark);
  let value: string | null = null;
  const kept = rawUrl
    .slice(mark + 1)
    .split("&")
    .filter((part) => {
      if (!part.startsWith(`${name}=`)) return true;
      value = part.slice(name.length + 1);
      return false;
    });
  return { base: kept.length ? `${head}?${kept.join("&")}` : head, value };
}

export function need(context: AdapterContext, key: string): string {
  const value = context.credentials[key];
  if (!value) throw new Error(`Clé « ${key} » absente de la configuration du partenaire`);
  return value;
}

export function setting(context: AdapterSettings, key: string): string | undefined {
  const value = context.settings[key];
  return value === undefined || value === "" ? undefined : String(value);
}

export function param(request: PostbackRequest, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = request.query[name];
    // Une macro que le partenaire n'a pas remplacée n'est pas une valeur.
    if (value !== undefined && value !== "" && !/^(\[%.*%\]|\{.*\})$/.test(value)) return value;
  }
  return undefined;
}

export function requireParam(request: PostbackRequest, ...names: string[]): string {
  const value = param(request, ...names);
  if (value === undefined) throw new PostbackFormatError(`Paramètre « ${names[0]} » manquant`);
  return value;
}

export function usdParam(request: PostbackRequest, ...names: string[]): bigint {
  const value = requireParam(request, ...names);
  try {
    return parsePartnerUsd(value);
  } catch {
    throw new PostbackFormatError(`Montant « ${names[0]} » illisible`);
  }
}

export function plainAck(bodies: Partial<Record<AckKind, Partial<Acknowledgement>>> = {}) {
  const defaults: Record<AckKind, Acknowledgement> = {
    accepted: { status: 200, body: "1", contentType: "text/plain" },
    duplicate: { status: 200, body: "1", contentType: "text/plain" },
    invalid: { status: 403, body: "invalid signature", contentType: "text/plain" },
    error: { status: 500, body: "error", contentType: "text/plain" },
  };
  return (kind: AckKind): Acknowledgement => ({ ...defaults[kind], ...bodies[kind] });
}

export function withParams(url: string, params: Record<string, string | undefined>): string {
  const target = new URL(url);
  for (const [key, value] of Object.entries(params)) if (value !== undefined) target.searchParams.set(key, value);
  return target.toString();
}

export function cleanText(value: unknown, max = 2000): string {
  if (typeof value !== "string") return "";
  // Les catalogues contiennent du HTML d'annonceur : on n'en garde que le texte.
  return value
    .replace(/<(br|\/p|\/li)\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&(#39|apos);/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

export function httpsUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** Valeur simple lue dans une réponse de partenaire ; un objet inattendu donne une chaîne vide. */
export function scalar(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" || typeof value === "bigint" || typeof value === "boolean" ? String(value) : "";
}

export function isoCountries(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,|;\s]+/) : [];
  const codes = list
    .map((item) => (typeof item === "string" ? item : typeof item === "object" && item ? scalar((item as { code?: unknown }).code) : ""))
    .map((code) => code.trim().toUpperCase())
    .map((code) => (code === "ALL" || code === "WW" || code === "GLOBAL" ? "*" : code === "UK" ? "GB" : code))
    .filter((code) => code === "*" || /^[A-Z]{2}$/.test(code));
  return codes.includes("*") ? ["*"] : [...new Set(codes)];
}

export function devicesFrom(value: unknown): ("android" | "ios" | "desktop")[] {
  const text = (Array.isArray(value) ? value.map(scalar).join(" ") : scalar(value)).toLowerCase();
  const devices = new Set<"android" | "ios" | "desktop">();
  if (/android/.test(text)) devices.add("android");
  if (/ios|iphone|ipad/.test(text)) devices.add("ios");
  if (/desktop|web|windows|mac(?!ro)/.test(text)) devices.add("desktop");
  return [...devices];
}

export function categoryFrom(value: unknown, fallback: CategoryCode = "SPONSORED"): CategoryCode {
  const text = (Array.isArray(value) ? value.map(scalar).join(" ") : scalar(value)).toLowerCase();
  if (/survey|sondage|research/.test(text)) return "SURVEY";
  if (/video|watch/.test(text)) return "VIDEO";
  if (/game|gaming|app|install|mobile/.test(text)) return "APP_GAME";
  if (/visit|click|content|website/.test(text)) return "VISIT";
  return fallback;
}

/**
 * Lecture d'un catalogue dont le format exact dépend du contrat (AdGem, Torox).
 * On accepte les noms de champs usuels et on écarte toute offre sans
 * identifiant, sans montant ou sans pays : mieux vaut une offre absente qu'une
 * offre affichée au mauvais endroit.
 */
export function readLooseCatalog(payload: unknown): Array<Record<string, unknown>> {
  const seek = (node: unknown, depth: number): Array<Record<string, unknown>> | null => {
    if (depth > 4 || node === null || typeof node !== "object") return null;
    if (Array.isArray(node)) return node.every((item) => item && typeof item === "object") ? (node as Array<Record<string, unknown>>) : null;
    for (const key of ["offers", "data", "results", "surveys", "response"]) {
      const found = seek((node as Record<string, unknown>)[key], depth + 1);
      if (found) return found;
    }
    return null;
  };
  return seek(payload, 0) ?? [];
}

export function firstOf(record: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) if (record[key] !== undefined && record[key] !== null && record[key] !== "") return record[key];
  return undefined;
}
