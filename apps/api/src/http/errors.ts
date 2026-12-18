import { Catch, HttpException, Inject, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import type { Response } from "express";
import { captureError, DomainError, fromDatabase, type Context } from "@taskora/core";
import { CONTEXT } from "./decorators.js";
import type { ApiRequest } from "./request.js";

interface Payload {
  status: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

const HTTP_CODES: Record<number, string> = { 400: "BAD_REQUEST", 401: "UNAUTHENTICATED", 403: "FORBIDDEN", 404: "NOT_FOUND", 405: "METHOD_NOT_ALLOWED", 413: "PAYLOAD_TOO_LARGE", 415: "UNSUPPORTED_MEDIA", 429: "RATE_LIMITED" };

function isZodError(error: unknown): error is { issues: Array<{ path: PropertyKey[]; message: string; code: string }> } {
  return Boolean(error) && (error as { name?: string }).name === "ZodError" && Array.isArray((error as { issues?: unknown }).issues);
}

function describe(error: unknown): Payload {
  if (error instanceof DomainError) return { status: error.status, code: error.code, message: error.message, details: error.details };
  if (isZodError(error)) {
    // Les messages zod sont des clés (« email », « tooShort ») : l'interface les traduit.
    return { status: 422, code: "VALIDATION", message: "Certaines valeurs sont invalides", details: { issues: error.issues.map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message, code: issue.code })) } };
  }
  const database = fromDatabase(error);
  if (database) return { status: database.status, code: database.code, message: database.message };
  const candidate = error as { code?: string; type?: string; status?: number };
  if (candidate?.code === "LIMIT_FILE_SIZE") return { status: 413, code: "FILE_TOO_LARGE", message: "Fichier trop volumineux" };
  if (candidate?.code?.startsWith?.("LIMIT_")) return { status: 400, code: "UPLOAD_REFUSED", message: "Envoi de fichier refusé" };
  if (candidate?.type === "entity.too.large") return { status: 413, code: "PAYLOAD_TOO_LARGE", message: "Requête trop volumineuse" };
  if (candidate?.type === "entity.parse.failed") return { status: 400, code: "INVALID_JSON", message: "Corps de requête illisible" };
  if (error instanceof HttpException) {
    const status = error.getStatus();
    return { status, code: HTTP_CODES[status] ?? "HTTP_ERROR", message: status === 404 ? "Ressource introuvable" : error.message };
  }
  return { status: 500, code: "INTERNAL", message: "Une erreur inattendue est survenue. L'équipe est prévenue." };
}

/**
 * Toutes les erreurs sortent sous la même forme :
 * `{ error: { code, message, details?, requestId } }`. Une erreur inattendue ne
 * révèle rien de l'intérieur ; la référence permet de la retrouver dans les journaux.
 */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<ApiRequest>();
    const payload = describe(error);
    if (payload.status >= 500) {
      this.ctx.logger.error({ err: error, requestId: request.requestId, path: request.path }, "Erreur non prévue");
      captureError(error, { requestId: request.requestId });
    }
    if (payload.status === 429 && typeof payload.details?.retryAfter === "number") response.setHeader("Retry-After", String(payload.details.retryAfter));
    if (response.headersSent) return;
    response.status(payload.status).json({ error: { code: payload.code, message: payload.message, details: payload.details, requestId: request.requestId } });
  }
}
