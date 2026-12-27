import { Pool } from "pg";
import { loadWorkerConfig } from "./config.js";
import { EspeakAudioSynthesizer } from "./audio-synthesizer.js";
import { WorkerRepository } from "./repository.js";
import { WorkerRuntime } from "./runtime.js";
import { createScriptHandler } from "./script-handler.js";
import { createVoiceAudioHandler } from "./voice-handler.js";
import { createVisualsPlanHandler } from "./production-plans.js";
import type { TaskHandler, WorkerLogger } from "./types.js";

const config = loadWorkerConfig();
const logger: WorkerLogger = {
  info: (message, fields) => console.info(JSON.stringify({ level: "info", message, ...fields })),
  error: (message, fields) => console.error(JSON.stringify({ level: "error", message, ...fields })),
};

const providersReady = Boolean(
  config.openAiApiKey && config.geminiApiKey &&
  config.openAiInputCostPerMillionUsd > 0 && config.openAiOutputCostPerMillionUsd > 0 &&
  config.geminiInputCostPerMillionUsd > 0 && config.geminiOutputCostPerMillionUsd > 0,
);
const handlers: Map<string, TaskHandler> = new Map();

if (config.enabled && config.databaseUrl) {
  const pool = new Pool({
    connectionString: config.databaseUrl,
    max: config.concurrency + 2,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    application_name: "fvdc-worker",
    ssl: { rejectUnauthorized: true },
  });
  const repository = new WorkerRepository(pool);

  handlers.set("voice", createVoiceAudioHandler(repository, new EspeakAudioSynthesizer()));
  handlers.set("visuals", createVisualsPlanHandler(repository));

  if (providersReady) {
    handlers.set("script", createScriptHandler(repository, config, {
      primaryProvider: config.aiPrimaryProvider,
      fallbackProvider: config.aiFallbackProvider,
      openAiApiKey: config.openAiApiKey!,
      geminiApiKey: config.geminiApiKey!,
      openAiModel: config.openAiModel,
      geminiModel: config.geminiModel,
      openAiInputCostPerMillionUsd: config.openAiInputCostPerMillionUsd,
      openAiOutputCostPerMillionUsd: config.openAiOutputCostPerMillionUsd,
      geminiInputCostPerMillionUsd: config.geminiInputCostPerMillionUsd,
      geminiOutputCostPerMillionUsd: config.geminiOutputCostPerMillionUsd,
    }));
  } else {
    logger.info("Script handler is not registered: provider credentials and all four positive token-price settings are required.");
  }

  logger.info("Local eSpeak-NG voice synthesis is registered; visual planning remains deterministic and media-provider-free.");
  const runtime = new WorkerRuntime(repository, handlers, config, logger);
  const requestShutdown = () => runtime.stop();
  process.once("SIGINT", requestShutdown);
  process.once("SIGTERM", requestShutdown);
  await runtime.run();
  await pool.end();
} else {
  logger.info("FVDC worker is safely disabled. Set FVDC_WORKER_ENABLED=true only after provisioning its dedicated database role.");
}
