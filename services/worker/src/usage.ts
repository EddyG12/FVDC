import type { WorkerConfig } from "./config.js";
import type { WorkerRepository } from "./repository.js";
import type { AiUsageInput, WorkerLogger } from "./types.js";

export async function recordAiUsage(
  repository: Pick<WorkerRepository, "recordAiUsage">,
  config: Pick<WorkerConfig, "aiSpendAlertThresholdsUsd">,
  logger: WorkerLogger,
  input: AiUsageInput,
): Promise<void> {
  const result = await repository.recordAiUsage(input, config.aiSpendAlertThresholdsUsd);
  if (!result.inserted) {
    logger.info("Duplicate AI usage event ignored.", { taskId: input.taskId, requestKey: input.requestKey });
    return;
  }

  logger.info("AI usage recorded.", {
    taskId: input.taskId,
    provider: input.provider,
    model: input.model,
    operation: input.operation,
    inputTokens: input.inputTokens,
    outputTokens: input.outputTokens,
    estimatedCostUsd: input.estimatedCostUsd,
    monthlyTotalUsd: result.monthlyTotalUsd,
  });

  for (const thresholdUsd of result.alertsTriggeredUsd) {
    logger.error("AI monthly spend alert threshold crossed; production remains enabled.", {
      thresholdUsd,
      monthlyTotalUsd: result.monthlyTotalUsd,
      ownerId: "redacted",
    });
  }
}
