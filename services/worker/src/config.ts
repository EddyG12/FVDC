export type AiProvider = "openai" | "gemini";

export interface WorkerConfig {
  databaseUrl: string;
  workerId: string;
  pollIntervalMs: number;
  leaseSeconds: number;
  concurrency: number;
  enabled: boolean;
  aiPrimaryProvider: AiProvider;
  aiFallbackProvider: AiProvider;
  aiSpendAlertThresholdsUsd: number[];
  openAiApiKey?: string;
  geminiApiKey?: string;
  openAiModel: string;
  geminiModel: string;
  openAiInputCostPerMillionUsd: number;
  openAiOutputCostPerMillionUsd: number;
  geminiInputCostPerMillionUsd: number;
  geminiOutputCostPerMillionUsd: number;
  imageGenerationEnabled: boolean;\n  videoAssemblyEnabled: boolean;
  openAiImageModel: string;
  supabaseUrl: string;
  storageServiceRoleKey?: string;
}

function positiveInteger(value: string | undefined, fallback: number, maximum: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new Error("Invalid worker numeric configuration.");
  }
  return parsed;
}

function provider(value: string | undefined, fallback: AiProvider): AiProvider {
  const selected = value?.trim().toLowerCase() || fallback;
  if (selected !== "openai" && selected !== "gemini") {
    throw new Error("AI provider must be either openai or gemini.");
  }
  return selected;
}

function spendThresholds(value: string | undefined): number[] {
  if (value === undefined || value.trim() === "") return [10, 25, 50];
  const thresholds = value.split(",").map((part) => Number(part.trim()));
  if (thresholds.length === 0 || thresholds.some((item) => !Number.isFinite(item) || item <= 0)) {
    throw new Error("FVDC_AI_SPEND_ALERT_THRESHOLDS_USD must be a comma-separated list of positive amounts.");
  }
  const unique = [...new Set(thresholds)].sort((a, b) => a - b);
  if (unique.length !== thresholds.length) {
    throw new Error("FVDC_AI_SPEND_ALERT_THRESHOLDS_USD must not contain duplicates.");
  }
  return unique;
}

function costRate(value: string | undefined, name: string): number {
  if (value === undefined || value.trim() === "") return 0;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`${name} must be a non-negative USD amount per million tokens.`);
  return parsed;
}

export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const databaseUrl = env.FVDC_WORKER_DATABASE_URL?.trim() ?? "";
  if (env.FVDC_WORKER_ENABLED === "true" && !databaseUrl) {
    throw new Error("FVDC_WORKER_DATABASE_URL is required when the worker is enabled.");
  }

  const leaseSeconds = positiveInteger(env.FVDC_WORKER_LEASE_SECONDS, 60, 3_600);
  if (leaseSeconds < 15) throw new Error("FVDC_WORKER_LEASE_SECONDS must be between 15 and 3600.");

  const aiPrimaryProvider = provider(env.FVDC_AI_PRIMARY_PROVIDER, "openai");
  const aiFallbackProvider = provider(env.FVDC_AI_FALLBACK_PROVIDER, "gemini");
  if (aiPrimaryProvider === aiFallbackProvider) {
    throw new Error("AI primary and fallback providers must be different.");
  }

  const spendThresholdsUsd = spendThresholds(env.FVDC_AI_SPEND_ALERT_THRESHOLDS_USD);
  const supabaseUrl = env.SUPABASE_URL?.trim().replace(/\/$/, "") ?? "";
  if (supabaseUrl) {
    const parsed = new URL(supabaseUrl);
    if (parsed.protocol !== "https:" || parsed.origin !== supabaseUrl || parsed.pathname !== "/" || parsed.search || parsed.hash) {
      throw new Error("SUPABASE_URL must be a valid HTTPS project origin.");
    }
  }

  return {
    databaseUrl,
    workerId: env.FVDC_WORKER_ID?.trim() || crypto.randomUUID(),
    pollIntervalMs: positiveInteger(env.FVDC_WORKER_POLL_INTERVAL_MS, 2_000, 60_000),
    leaseSeconds,
    concurrency: positiveInteger(env.FVDC_WORKER_CONCURRENCY, 2, 16),
    enabled: env.FVDC_WORKER_ENABLED === "true",
    aiPrimaryProvider,
    aiFallbackProvider,
    aiSpendAlertThresholdsUsd: spendThresholdsUsd,
    ...(env.OPENAI_API_KEY?.trim() ? { openAiApiKey: env.OPENAI_API_KEY.trim() } : {}),
    ...(env.GEMINI_API_KEY?.trim() ? { geminiApiKey: env.GEMINI_API_KEY.trim() } : {}),
    openAiModel: env.FVDC_OPENAI_MODEL?.trim() || "gpt-6-luna",
    geminiModel: env.FVDC_GEMINI_MODEL?.trim() || "gemini-3.8-flash",
    openAiInputCostPerMillionUsd: costRate(env.FVDC_OPENAI_INPUT_USD_PER_MILLION, "FVDC_OPENAI_INPUT_USD_PER_MILLION"),
    openAiOutputCostPerMillionUsd: costRate(env.FVDC_OPENAI_OUTPUT_USD_PER_MILLION, "FVDC_OPENAI_OUTPUT_USD_PER_MILLION"),
    geminiInputCostPerMillionUsd: costRate(env.FVDC_GEMINI_INPUT_USD_PER_MILLION, "FVDC_GEMINI_INPUT_USD_PER_MILLION"),
    geminiOutputCostPerMillionUsd: costRate(env.FVDC_GEMINI_OUTPUT_USD_PER_MILLION, "FVDC_GEMINI_OUTPUT_USD_PER_MILLION"),
    imageGenerationEnabled: env.FVDC_IMAGE_GENERATION_ENABLED === "true",\n    videoAssemblyEnabled: env.FVDC_VIDEO_ASSEMBLY_ENABLED === "true",
    openAiImageModel: env.FVDC_OPENAI_IMAGE_MODEL?.trim() || "gpt-image-1",
    supabaseUrl,
    ...(env.FVDC_STORAGE_SERVICE_ROLE_KEY?.trim()
      ? { storageServiceRoleKey: env.FVDC_STORAGE_SERVICE_ROLE_KEY.trim() }
      : {}),
  };
}
