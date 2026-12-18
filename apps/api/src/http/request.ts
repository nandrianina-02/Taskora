import type { Request, Response } from "express";
import { asLocale, type Locale } from "@taskora/shared";
import type { Actor, auth, Config, Origin } from "@taskora/core";

export type Session = auth.ActiveSession;

export const SESSION_COOKIE = "taskora_session";
export const DEVICE_COOKIE = "taskora_device";
export const REFERRAL_COOKIE = "taskora_ref";
export const LOCALE_COOKIE = "NEXT_LOCALE";
export const CSRF_HEADER = "x-taskora-csrf";

export interface ApiRequest extends Request {
  auth?: Session | null;
  /** Jeton lu dans l'en-tête Authorization plutôt que dans un cookie : pas de CSRF possible. */
  bearer?: boolean;
  requestId: string;
  startedAt: number;
  rawBody?: Buffer;
  /** Posés par la garde, avant tout contrôleur. */
  origin: Origin;
  actor?: Actor;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function deviceOf(request: ApiRequest): string | undefined {
  const cookie = (request.cookies as Record<string, string> | undefined)?.[DEVICE_COOKIE];
  const header = request.get("x-taskora-device");
  const value = cookie ?? header;
  return value && UUID.test(value) ? value.toLowerCase() : undefined;
}

/**
 * Le pays vient de l'en-tête posé par le CDN. Il sert aux signaux antifraude,
 * jamais à l'éligibilité : celle-ci suit le pays déclaré du compte (CDC 6.2).
 */
export function originOf(config: Config, request: ApiRequest): Origin {
  const header = request.get(config.GEO_HEADER);
  const country = header && /^[A-Za-z]{2}$/.test(header) && !["XX", "T1"].includes(header.toUpperCase()) ? header.toUpperCase() : undefined;
  return { ip: request.ip, country, userAgent: request.get("user-agent")?.slice(0, 400), deviceId: deviceOf(request), requestId: request.requestId };
}

export function localeOf(request: ApiRequest): Locale {
  const explicit = request.get("x-taskora-locale") ?? (request.cookies as Record<string, string> | undefined)?.[LOCALE_COOKIE];
  if (explicit) return asLocale(explicit);
  if (request.auth?.user.locale) return asLocale(request.auth.user.locale);
  return /^en\b/i.test(request.get("accept-language") ?? "") ? "en" : "fr";
}

export function actorOf(config: Config, request: ApiRequest): Actor {
  const session = request.auth;
  if (!session) throw new Error("Session absente sur une route protégée");
  return { ...originOf(config, request), id: session.user.id, permissions: session.permissions, roles: session.roles, mfa: session.mfa };
}

export function setSessionCookie(config: Config, response: Response, session: { token: string; expiresAt: Date }): void {
  response.cookie(SESSION_COOKIE, session.token, { httpOnly: true, secure: config.cookieSecure, sameSite: "lax", path: "/", expires: session.expiresAt });
}

export function clearSessionCookie(config: Config, response: Response): void {
  response.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: config.cookieSecure, sameSite: "lax", path: "/" });
}

/**
 * L'application mobile ne garde pas de cookie : elle reçoit le jeton dans la
 * réponse et le renvoie en Authorization. Le navigateur, lui, ne le voit jamais.
 */
export function sessionBody(request: ApiRequest, session: { token: string; expiresAt: Date }) {
  return request.get("x-taskora-client") === "app" ? { token: session.token, expiresAt: session.expiresAt } : { expiresAt: session.expiresAt };
}

export const isStaff = (session: Session | null | undefined): boolean => Boolean(session?.roles.some((role) => role !== "USER"));
