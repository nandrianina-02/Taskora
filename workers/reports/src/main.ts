import { runWorker } from "@taskora/core";

// Rapports, purge des données, exports et suppressions, clôture des demandes inactives (CDC 15, 21.3, 24)
await runWorker("worker-reports", ["reports"]);
