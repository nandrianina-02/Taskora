import { runWorker } from "@taskora/core";

// Synchronisation des offres partenaires, expiration et contrôle des connexions (CDC 7.3)
await runWorker("worker-offers-sync", ["offers"]);
