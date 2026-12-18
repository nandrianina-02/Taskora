/**
 * Garde-fou de mise en production (CDC 27) : aucun changement financier
 * critique ne part en production sans validation humaine explicite.
 *
 *   node scripts/release-guard.mjs <référence de la version en production>
 *
 * Liste les fichiers sensibles modifiés entre cette référence et HEAD. Sortie 0
 * s'il n'y en a aucun, 3 s'il y en a et que RELEASE_FINANCIAL_ACK ne vaut pas
 * « CHANGEMENT_FINANCIER_VALIDE », 1 en cas d'erreur. Le flux de déploiement
 * s'arrête sur tout code non nul.
 *
 * Une liste d'inclusion plutôt qu'une détection fine : un faux positif coûte
 * une confirmation, un faux négatif peut coûter de l'argent aux membres.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const SENSITIVE = [
  // Registre, soldes, retraits, gains et leur répartition (CDC 8, 9, 10).
  /^packages\/core\/src\/(ledger|wallet|withdrawals|rewards|finance|conversions|growth|disputes|tasks)\//,
  // Notifications et identifiants des partenaires : ce qui crée un gain (CDC 7).
  /^packages\/core\/src\/partners\//,
  /^packages\/partner-engine\//,
  // Envoi des paiements (CDC 10, 11).
  /^packages\/payment-engine\//,
  // Décisions antifraude qui bloquent un gain ou un retrait (CDC 12).
  /^packages\/core\/src\/fraud\//,
  // Calcul des montants, partagé par tous.
  /^packages\/shared\/src\/money\.ts$/,
  // Schéma et migrations : une migration ne se défait pas sans restauration.
  /^packages\/database\/prisma\//,
  // Points d'entrée qui déclenchent ces opérations. public.controller.ts reçoit
  // les rappels des partenaires (/webhooks) en plus des pages publiques.
  /^apps\/api\/src\/modules\/(wallet|withdrawals|public)\.controller\.ts$/,
  /^apps\/api\/src\/modules\/admin\/money\.controller\.ts$/,
  /^workers\/(conversions|payouts)\//,
  // Tâches qui libèrent des gains ou réconcilient des paiements.
  /^packages\/core\/src\/jobs\//,
];

const ACK = "CHANGEMENT_FINANCIER_VALIDE";

function git(...args) {
  const result = spawnSync("git", args, { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} : ${result.stderr.trim()}`);
  return result.stdout;
}

try {
  const base = process.argv[2];
  if (!base) throw new Error("Indiquez la référence de la version actuellement en production.");
  const changed = git("diff", "--name-only", `${base}...HEAD`).split("\n").filter(Boolean);
  const sensitive = changed.filter((file) => SENSITIVE.some((pattern) => pattern.test(file)));
  const summary = process.env.GITHUB_STEP_SUMMARY;
  const report = (text) => {
    console.log(text);
    if (summary) appendFileSync(summary, `${text}\n`);
  };

  if (sensitive.length === 0) {
    report(`Aucun fichier financier sensible modifié depuis ${base} (${changed.length} fichier(s) au total).`);
    process.exit(0);
  }
  report(`## Changements financiers depuis ${base}\n`);
  for (const file of sensitive) report(`- \`${file}\``);
  if (process.env.RELEASE_FINANCIAL_ACK === ACK) {
    report(`\nConfirmation explicite reçue : déploiement autorisé.`);
    process.exit(0);
  }
  report(`\nDéploiement arrêté. Relire ces changements, les vérifier en préproduction, puis relancer avec la confirmation « ${ACK} ».`);
  process.exit(3);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
