import { Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { auth, DomainError, type Context } from "@taskora/core";
import type { Permission } from "@taskora/shared";
import { CONTEXT, MAINTENANCE_OK, NO_CSRF, PERMISSIONS, PUBLIC } from "./decorators.js";
import { actorOf, CSRF_HEADER, isStaff, originOf, SESSION_COOKIE, type ApiRequest } from "./request.js";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Garde unique, appliquée à toutes les routes : session, CSRF, maintenance,
 * permissions. Tout regrouper ici évite qu'une route oublie un contrôle.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    @Inject(CONTEXT) private readonly ctx: Context,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  private flag<T>(key: string, context: ExecutionContext): T | undefined {
    return this.reflector.getAllAndOverride<T>(key, [context.getHandler(), context.getClass()]);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ApiRequest>();
    const config = this.ctx.config;

    const header = request.get("authorization");
    const bearer = header?.startsWith("Bearer ") ? header.slice(7).trim() : undefined;
    const cookie = (request.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
    request.bearer = Boolean(bearer);
    request.auth = await auth.readSession(this.ctx, bearer ?? cookie);
    request.origin = originOf(config, request);
    if (request.auth) request.actor = actorOf(config, request);

    // Un formulaire d'un autre site ne peut pas poser d'en-tête personnalisé sans
    // l'accord CORS du nôtre : l'exiger suffit à bloquer les requêtes forgées.
    if (!SAFE.has(request.method) && !request.bearer && !this.flag<boolean>(NO_CSRF, context)) {
      const origin = request.get("origin");
      const allowed = [...config.origins, new URL(config.API_URL).origin];
      if (request.get(CSRF_HEADER) !== "1" || (origin && !allowed.includes(origin))) {
        throw new DomainError("CSRF", "Requête refusée : origine non reconnue", 403);
      }
    }

    if (!this.flag<boolean>(MAINTENANCE_OK, context) && !isStaff(request.auth) && (await this.ctx.settings.get("platform.maintenance"))) {
      throw new DomainError("MAINTENANCE", "Taskora est en maintenance, revenez dans quelques minutes", 503);
    }

    if (this.flag<boolean>(PUBLIC, context)) return true;
    const session = request.auth;
    if (!session) throw new DomainError("UNAUTHENTICATED", "Connectez-vous pour continuer", 401);

    const needed = this.flag<Permission[]>(PERMISSIONS, context) ?? [];
    if (needed.length === 0) return true;
    const missing = needed.filter((permission) => !session.permissions.has(permission));
    if (missing.length) throw new DomainError("FORBIDDEN", "Vous n'avez pas accès à cette action", 403, { missing });
    // Là où l'argent est réel (préproduction, production), toute route de
    // l'équipe exige une session ouverte avec la double authentification (CDC 4.5).
    // En développement, on s'en passe pour pouvoir tester l'administration.
    if (config.isStrict && !session.mfa) {
      throw new DomainError("MFA_REQUIRED", "Activez la double authentification pour accéder à l'administration", 403);
    }
    return true;
  }
}
