import { runWorker } from "@taskora/core";

// Évaluation du risque des comptes (CDC 12)
await runWorker("worker-fraud", ["fraud"]);
