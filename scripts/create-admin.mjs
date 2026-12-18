/**
 * Crée (ou promeut) un compte de l'équipe.
 *
 *   npm run admin:create -- --email vous@exemple.com [--first Prénom] [--last Nom] [--country MG] [--role ADMIN]
 *
 * Le mot de passe est lu dans TASKORA_ADMIN_PASSWORD ; à défaut, un mot de
 * passe aléatoire est produit et affiché une seule fois. La double
 * authentification devra être activée à la première connexion : hors
 * développement, l'administration est fermée sans elle (CDC 4.5).
 */
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    first: { type: "string", default: "Équipe" },
    last: { type: "string", default: "Taskora" },
    country: { type: "string", default: "MG" },
    role: { type: "string", default: "ADMIN" },
  },
});

if (!values.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.email)) {
  console.error("Indiquez une adresse valide : npm run admin:create -- --email vous@exemple.com");
  process.exit(1);
}

const given = process.env.TASKORA_ADMIN_PASSWORD;
if (given !== undefined && given.length < 12) {
  console.error("TASKORA_ADMIN_PASSWORD doit faire au moins 12 caractères.");
  process.exit(1);
}
const password = given ?? randomBytes(15).toString("base64url");

const { auth, closeContext, createContext, loadConfig } = await import("@taskora/core");
const config = loadConfig();
const ctx = createContext(config, "admin-cli");
try {
  const result = await auth.createStaffAccount(ctx, {
    email: values.email.trim().toLowerCase(),
    firstName: values.first,
    lastName: values.last,
    country: values.country.toUpperCase(),
    role: values.role.toUpperCase(),
    password,
  });
  console.log(`${result.created ? "Compte créé" : "Compte existant promu"} : ${values.email} (${values.role.toUpperCase()}).`);
  if (!given) console.log(`Mot de passe provisoire, affiché une seule fois : ${password}`);
  console.log("Activez la double authentification dès la première connexion (Paramètres, Sécurité).");
} catch (error) {
  console.error(`Échec : ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await closeContext(ctx);
}
