import { runWorker } from "@taskora/core";

// E-mails et notifications push (CDC 14)
await runWorker("worker-notifications", ["notifications"]);
