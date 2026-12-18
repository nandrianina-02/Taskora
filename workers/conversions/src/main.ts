import { runWorker } from "@taskora/core";

// Traitement des notifications de conversion et libération des récompenses (CDC 7.4, 22)
await runWorker("worker-conversions", ["conversions"]);
