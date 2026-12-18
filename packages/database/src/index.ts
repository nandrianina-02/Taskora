import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";

export * from "./generated/prisma/client.js";
export { seedReferenceData } from "./seed/reference.js";

export type Database = PrismaClient;
/** Client reçu dans une transaction : les méthodes de connexion en sont absentes. */
export type DatabaseTx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
export type AnyDatabase = Database | DatabaseTx;

export function createDatabase(url: string, options: { max?: number } = {}): Database {
  const adapter = new PrismaPg({
    connectionString: url,
    max: options.max ?? 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  return new PrismaClient({
    adapter,
    // Les erreurs remontent à l'appelant, qui les journalise ou les traite :
    // un doublon attendu n'a pas à remplir les journaux.
    log: ["warn"],
    // Les opérations financières verrouillent quelques lignes : dix secondes
    // laissent passer un pic sans masquer un interblocage.
    transactionOptions: { maxWait: 10_000, timeout: 20_000 },
  });
}
