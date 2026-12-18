import { fileURLToPath } from "node:url";
import { createDatabase } from "../index.js";
import { seedReferenceData } from "./reference.js";

try {
  process.loadEnvFile(fileURLToPath(new URL("../../../../.env", import.meta.url)));
} catch {
  // Les variables viennent alors de l'environnement.
}
// « || » : une variable laissée vide dans un fichier d'environnement doit retomber sur la suivante.
const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL est absente");
const db = createDatabase(url, { max: 2 });
try {
  await seedReferenceData(db);
  console.log("Données de référence à jour.");
} finally {
  await db.$disconnect();
}
