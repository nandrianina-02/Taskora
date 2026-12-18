import { runWorker } from "@taskora/core";

// Envoi des paiements, réconciliation, taux de change et contrôle nocturne du registre (CDC 10.5, 17.3, 26.5)
await runWorker("worker-payouts", ["payouts"]);
