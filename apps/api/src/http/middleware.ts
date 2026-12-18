import { randomUUID } from "node:crypto";
import { Inject, Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from "@nestjs/common";
import type { NextFunction, Response } from "express";
import { finalize, type Observable } from "rxjs";
import type { Context } from "@taskora/core";
import { CONTEXT } from "./decorators.js";
import { DEVICE_COOKIE, deviceOf, type ApiRequest } from "./request.js";

/** Compteurs lus par /metrics. En mémoire : chaque instance publie les siens. */
export const counters = {
  requests: new Map<string, number>(),
  durations: { count: 0, sum: 0 },
  rateLimited: 0,
};

const REQUEST_ID = /^[\w-]{8,64}$/;

/**
 * Référence de requête, cookie d'appareil et limite globale par adresse.
 * Les limites fines (connexion, retrait…) sont posées par le cœur ; celle-ci
 * protège seulement contre un débit absurde.
 */
export function requestMiddleware(ctx: Context) {
  return async (request: ApiRequest, response: Response, next: NextFunction): Promise<void> => {
    const incoming = request.get("x-request-id");
    request.requestId = incoming && REQUEST_ID.test(incoming) ? incoming : randomUUID();
    request.startedAt = performance.now();
    response.setHeader("x-request-id", request.requestId);

    // Identifiant d'appareil : aléatoire, sans lien avec le matériel. Il sert à
    // reconnaître un appareil déjà vu (CDC 4.5, 12.1), rien d'autre.
    if (!deviceOf(request) && !request.path.includes("/webhooks/")) {
      const value = randomUUID();
      (request.cookies as Record<string, string>)[DEVICE_COOKIE] = value;
      response.cookie(DEVICE_COOKIE, value, { httpOnly: true, secure: ctx.config.cookieSecure, sameSite: "lax", path: "/", maxAge: 2 * 365 * 86_400_000 });
    }

    response.on("finish", () => {
      const key = `${request.method} ${Math.floor(response.statusCode / 100)}xx`;
      counters.requests.set(key, (counters.requests.get(key) ?? 0) + 1);
      counters.durations.count += 1;
      counters.durations.sum += performance.now() - request.startedAt;
    });

    // Les partenaires envoient leurs notifications en rafales : leur débit est
    // contrôlé par la signature et le dédoublonnage, pas par cette limite.
    if (request.path.includes("/webhooks/") || request.path.startsWith("/health")) return next();
    try {
      const count = await ctx.store.increment(`rate:ip:${request.ip ?? "?"}`, 60);
      if (count > 600) {
        counters.rateLimited += 1;
        response.setHeader("Retry-After", "60");
        response.status(429).json({ error: { code: "RATE_LIMITED", message: "Trop de requêtes, réessayez dans une minute", requestId: request.requestId } });
        return;
      }
    } catch (error) {
      // Un stockage indisponible ne doit pas fermer le site : on laisse passer.
      ctx.logger.warn({ err: error }, "Limite de débit indisponible");
    }
    next();
  };
}

/**
 * Journal d'accès de l'administration (ajout au CDC 16) : qui a consulté ou
 * modifié quoi, et quand. Les corps ne sont pas conservés.
 */
@Injectable()
export class AdminAccessLog implements NestInterceptor {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<ApiRequest>();
    const response = context.switchToHttp().getResponse<Response>();
    if (!request.path.includes("/admin/")) return next.handle();
    return next.handle().pipe(
      finalize(() => {
        const actorId = request.auth?.user.id;
        if (!actorId) return;
        // L'écriture suit la réponse : si l'erreur survient, le statut sera celui du filtre.
        setImmediate(() => {
          void this.ctx.db.adminLog
            .create({
              data: {
                actorId,
                method: request.method,
                path: request.originalUrl.slice(0, 500),
                status: response.statusCode,
                durationMs: Math.round(performance.now() - request.startedAt),
                ip: request.ip,
                requestId: request.requestId,
              },
            })
            .catch((error: unknown) => this.ctx.logger.warn({ err: error }, "Journal d'accès non écrit"));
        });
      }),
    );
  }
}
