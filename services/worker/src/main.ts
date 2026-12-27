import { Pool } from "pg";
import { loadWorkerConfig } from "./config.js";
import { WorkerRepository } from "./repository.js";
import { WorkerRuntime } from "./runtime.js";
import type { TaskHandlers, WorkerLogger } from "./types.js";

const config = loadWorkerConfig();
const logger: WorkerLogger = {
  info: (message, fields) => console.info(JSON.stringify({ level: "info", message, ...fields })),
  error: (message, fields) => console.error(JSON.stringify({ level: "error", message, ...fields })),
};

// No production handlers are registered in this foundation release.
// Later agent/provider stages will add explicit handlers; unknown work is never claimed.
const handlers: TaskHandlers = new Map();

if (!config.enabled || !config.databaseUrl) {
  logger.info("FVDC worker is safely disabled. Set FVDC_WORKER_ENABLED=true after provisioning its dedicated database role.");
} else {
  const pool = new Pool({
    connectionString: config.databaseUrl,
    max: config.concurrency + 2,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    application_name: "fvdc-worker",
    ssl: { rejectUnauthorized: true },
  });
  const runtime = new WorkerRuntime(new WorkerRepository(pool), handlers, config, logger);

  const shutdown = async () => {
    runtime.stop();
    await pool.end();
  };
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
  await runtime.run();
  await pool.end();
}
