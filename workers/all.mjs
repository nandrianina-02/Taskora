// Toutes les files dans un seul processus : adapté à un petit serveur. Les
// workers séparés restent préférables dès que le volume grandit (CDC 18.3).
const { runWorker, QUEUES } = await import("@taskora/core");
await runWorker("workers", QUEUES);
