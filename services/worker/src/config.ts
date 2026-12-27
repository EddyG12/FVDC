export interface WorkerConfig {
  databaseUrl: string;
  workerId: string;
  pollIntervalMs: number;
  leaseSeconds: number;
  concurrency: number;
  enabled: boolean;
}

function positiveInteger(value: string | undefined, fallback: number, maximum: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new Error("Invalid worker numeric configuration.");
  }
  return parsed;
}

export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const databaseUrl = env.FVDC_WORKER_DATABASE_URL?.trim() ?? "";
  if (env.FVDC_WORKER_ENABLED === "true" && !databaseUrl) {
    throw new Error("FVDC_WORKER_DATABASE_URL is required when the worker is enabled.");
  }

  const leaseSeconds = positiveInteger(env.FVDC_WORKER_LEASE_SECONDS, 60, 3_600);
  if (leaseSeconds < 15) throw new Error("FVDC_WORKER_LEASE_SECONDS must be between 15 and 3600.");

  return {
    databaseUrl,
    workerId: env.FVDC_WORKER_ID?.trim() || crypto.randomUUID(),
    pollIntervalMs: positiveInteger(env.FVDC_WORKER_POLL_INTERVAL_MS, 2_000, 60_000),
    leaseSeconds,
    concurrency: positiveInteger(env.FVDC_WORKER_CONCURRENCY, 2, 16),
    enabled: env.FVDC_WORKER_ENABLED === "true",
  };
}
