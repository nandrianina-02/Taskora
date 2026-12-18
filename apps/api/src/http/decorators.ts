import { createParamDecorator, SetMetadata, type ExecutionContext } from "@nestjs/common";
import { ApiBody, ApiQuery } from "@nestjs/swagger";
import type { Permission } from "@taskora/shared";
import { z } from "@taskora/validation";
import { localeOf, type ApiRequest } from "./request.js";

export const CONTEXT = Symbol("taskora.context");

export const PUBLIC = "taskora:public";
export const NO_CSRF = "taskora:no-csrf";
export const MAINTENANCE_OK = "taskora:maintenance-ok";
export const PERMISSIONS = "taskora:permissions";

/** Route accessible sans session. */
export const Public = () => SetMetadata(PUBLIC, true);
/** Appelée par un serveur tiers, qui n'envoie ni cookie ni en-tête anti-CSRF. */
export const NoCsrf = () => SetMetadata(NO_CSRF, true);
/** Reste ouverte pendant une maintenance : connexion de l'équipe, notifications des partenaires. */
export const DuringMaintenance = () => SetMetadata(MAINTENANCE_OK, true);
/** Permissions exigées, toutes ensemble (CDC 2.5). */
export const Need = (...permissions: Permission[]) => SetMetadata(PERMISSIONS, permissions);

const request = (context: ExecutionContext) => context.switchToHttp().getRequest<ApiRequest>();

export const CurrentSession = createParamDecorator((_data: unknown, context: ExecutionContext) => request(context).auth);
export const Me = createParamDecorator((_data: unknown, context: ExecutionContext) => request(context).auth?.user);
export const From = createParamDecorator((_data: unknown, context: ExecutionContext) => request(context).origin);
export const Lang = createParamDecorator((_data: unknown, context: ExecutionContext) => localeOf(request(context)));
export const ActorOf = createParamDecorator((_data: unknown, context: ExecutionContext) => request(context).actor);

type Schema = z.ZodType;

/** Schéma JSON pour la documentation Swagger, construit depuis le schéma zod qui valide vraiment. */
export function jsonSchema(schema: Schema): Record<string, unknown> {
  try {
    const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
    return rest;
  } catch {
    return { type: "object" };
  }
}

// Le schéma voyage sous une clé à nous : NestJS prendrait un schéma zod nu pour
// un pipe (il a une méthode « transform »), et la clé « schema » pour sa propre
// validation, qui ne produit pas notre format d'erreur.
const parseBody = createParamDecorator((data: { zod: Schema }, context: ExecutionContext) => data.zod.parse(request(context).body ?? {}));
const parseQuery = createParamDecorator((data: { zod: Schema }, context: ExecutionContext) => data.zod.parse(request(context).query ?? {}));

/**
 * Corps validé par zod avant d'atteindre le cœur (CLAUDE.md : « valider toute
 * entrée venant du client »). Le même schéma documente la route.
 */
export function Input(schema: Schema): ParameterDecorator {
  return (target, key, index) => {
    parseBody({ zod: schema })(target, key, index);
    const descriptor = key === undefined ? undefined : Object.getOwnPropertyDescriptor(target, key);
    if (key !== undefined && descriptor) ApiBody({ schema: jsonSchema(schema) })(target, key, descriptor);
  };
}

/** Paramètres de requête validés, chacun documenté. */
export function Filters(schema: Schema): ParameterDecorator {
  return (target, key, index) => {
    parseQuery({ zod: schema })(target, key, index);
    const descriptor = key === undefined ? undefined : Object.getOwnPropertyDescriptor(target, key);
    if (key === undefined || !descriptor) return;
    const shape = jsonSchema(schema) as { properties?: Record<string, Record<string, unknown>>; required?: string[] };
    for (const [name, property] of Object.entries(shape.properties ?? {})) {
      ApiQuery({ name, required: shape.required?.includes(name) ?? false, schema: property })(target, key, descriptor);
    }
  };
}

/** Identifiant de ressource : un UUID, sinon la requête s'arrête avant la base. */
export const Id = createParamDecorator((name: string | undefined, context: ExecutionContext) => {
  const value = request(context).params[name ?? "id"];
  return z.uuid("identifier").parse(value);
});
