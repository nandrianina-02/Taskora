/**
 * Erreur attendue, destinée à l'utilisateur. Le code est stable et traduit par
 * l'interface (« errors.<code> ») ; le message français sert aux journaux et
 * aux intégrateurs.
 */
export class DomainError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export const notFound = (what = "Élément") => new DomainError("NOT_FOUND", `${what} introuvable`, 404);
export const forbidden = (message = "Action non autorisée") => new DomainError("FORBIDDEN", message, 403);
export const conflict = (code: string, message: string) => new DomainError(code, message, 409);

/** Erreurs levées par les garde-fous SQL, ramenées à un code stable. */
export function fromDatabase(error: unknown): DomainError | null {
  const text = error instanceof Error ? `${error.message} ${JSON.stringify((error as { meta?: unknown }).meta ?? "")}` : String(error);
  if (text.includes("LEDGER_NEGATIVE")) return new DomainError("INSUFFICIENT_FUNDS", "Solde insuffisant", 422);
  if (text.includes("LEDGER_UNBALANCED") || text.includes("LEDGER_DIRECT") || text.includes("IMMUTABLE")) {
    return new DomainError("LEDGER_GUARD", "Opération refusée par le registre", 500);
  }
  return null;
}

export function isUniqueViolation(error: unknown, ...fields: string[]): boolean {
  const candidate = error as { code?: string; meta?: unknown; message?: string };
  if (candidate?.code !== "P2002" && !/Unique constraint|23505/.test(candidate?.message ?? "")) return false;
  const text = `${JSON.stringify(candidate.meta ?? "")} ${candidate.message ?? ""}`;
  return fields.length === 0 || fields.some((field) => text.includes(field));
}
