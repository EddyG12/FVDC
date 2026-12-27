import type { WorkerConfig } from "./config.js";
import type { WorkerRepository } from "./repository.js";
import type { TaskHandler } from "./types.js";
import { generateScript, type ProviderConfig } from "./providers.js";

export function createScriptHandler(
  repository: WorkerRepository,
  workerConfig: WorkerConfig,
  providerConfig: ProviderConfig,
): TaskHandler {
  return async ({ task, signal }) => {
    const brief = typeof task.payload.brief === "string" ? task.payload.brief.trim() : "";
    if (brief.length < 10 || brief.length > 5000) throw new Error("invalid_script_brief");

    const existing = await repository.getScriptOutput(task.task_id);
    if (existing) {
      return { scriptOutputId: existing.id, contentVersion: existing.content_version, provider: existing.provider };
    }

    const generated = await generateScript(brief, providerConfig, signal);
    const saved = await repository.saveScriptOutput(task, generated, workerConfig.aiSpendAlertThresholdsUsd);
    return {
      scriptOutputId: saved.id,
      contentVersion: saved.content_version,
      provider: saved.provider,
      model: saved.model,
    };
  };
}
