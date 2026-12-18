import { fileURLToPath } from "node:url";
import { defineConfig } from "prisma/config";

// Le fichier .env vit à la racine du dépôt, pas dans ce paquet. Son absence
// est normale en production, où les variables viennent de l'hébergeur.
try {
  process.loadEnvFile(fileURLToPath(new URL("../../.env", import.meta.url)));
} catch {
  // rien à charger
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // DIRECT_DATABASE_URL contourne un éventuel répartiteur de connexions, que
    // les migrations ne supportent pas.
    // « || » et non « ?? » : une ligne laissée vide dans un fichier d'environnement
    // vaut "", qui doit retomber sur la valeur suivante.
    url: process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL || "postgresql://localhost:5432/taskora",
  },
});
