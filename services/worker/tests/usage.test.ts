import test from "node:test";
import assert from "node:assert/strict";
import { loadWorkerConfig } from "../src/config.js";
import { recordAiUsage } from "../src/usage.js";
import type { WorkerLogger } from "../src/types.js";

test("defaults to OpenAI primary, Gemini fallback and alert thresholds without a spend cap", () => {
  const config = loadWorkerConfig({});
  assert.equal(config.aiPrimaryProvider, "openai");
  assert.equal(config.aiFallbackProvider, "gemini");
  assert.deepEqual(config.aiSpendAlertThresholdsUsd, [10, 25, 50]);
  assert.equal(config.openAiModel, "gpt-4.1-mini");
  assert.equal(config.geminiModel, "gemini-2.5-flash");
  assert.equal(config.openAiApiKey, undefined);
});

test("allows configurable thresholds and rejects identical providers", () => {
  const config = loadWorkerConfig({
    FVDC_AI_SPEND_ALERT_THRESHOLDS_USD: "5, 20, 100",
    FVDC_AI_PRIMARY_PROVIDER: "gemini",
    FVDC_AI_FALLBACK_PROVIDER: "openai",
  });
  assert.deepEqual(config.aiSpendAlertThresholdsUsd, [5, 20, 100]);
  assert.equal(config.aiPrimaryProvider, "gemini");
  assert.throws(() => loadWorkerConfig({
    FVDC_AI_PRIMARY_PROVIDER: "openai",
    FVDC_AI_FALLBACK_PROVIDER: "openai",
  }), /must be different/);
});

test("rejects invalid or duplicate alert thresholds", () => {
  assert.throws(() => loadWorkerConfig({ FVDC_AI_SPEND_ALERT_THRESHOLDS_USD: "0,10" }));
  assert.throws(() => loadWorkerConfig({ FVDC_AI_SPEND_ALERT_THRESHOLDS_USD: "10,10" }));
});

test("records usage idempotently and logs crossed thresholds without stopping production", async () => {
  const messages: string[] = [];
  const logger: WorkerLogger = {
    info: (message) => messages.push(message),
    error: (message) => messages.push(message),
  };
  let calls = 0;
  const repository = {
    recordAiUsage: async () => {
      calls += 1;
      return { inserted: true, monthlyTotalUsd: 27.5, alertsTriggeredUsd: [10, 25] };
    },
  };
  await recordAiUsage(repository as never, { aiSpendAlertThresholdsUsd: [10, 25, 50] }, logger, {
    taskId: "task-1",
    requestKey: "script-v1",
    provider: "openai",
    model: "configured-model",
    operation: "script_generation",
    inputTokens: 100,
    outputTokens: 200,
    estimatedCostUsd: 0.025,
  });
  assert.equal(calls, 1);
  assert.ok(messages.some((message) => message.includes("AI monthly spend alert threshold crossed")));
});

test("does not emit duplicate spend alerts when the usage event was already recorded", async () => {
  const messages: string[] = [];
  const logger: WorkerLogger = {
    info: (message) => messages.push(message),
    error: (message) => messages.push(message),
  };
  const repository = {
    recordAiUsage: async () => ({
      inserted: false,
      monthlyTotalUsd: 27.5,
      alertsTriggeredUsd: [],
    }),
  };
  await recordAiUsage(repository as never, { aiSpendAlertThresholdsUsd: [10, 25, 50] }, logger, {
    taskId: "task-duplicate",
    requestKey: "script-v1",
    provider: "openai",
    model: "configured-model",
    operation: "script_generation",
    inputTokens: 100,
    outputTokens: 200,
    estimatedCostUsd: 0.025,
  });
  assert.equal(messages.length, 1);
  assert.ok(messages[0]?.includes("Duplicate AI usage event ignored"));
});

test("provider credentials and token prices are opt-in and validated", () => {
  const configured = loadWorkerConfig({
    OPENAI_API_KEY: "test-openai",
    GEMINI_API_KEY: "test-gemini",
    FVDC_OPENAI_INPUT_USD_PER_MILLION: "0.4",
    FVDC_OPENAI_OUTPUT_USD_PER_MILLION: "1.6",
    FVDC_GEMINI_INPUT_USD_PER_MILLION: "0.3",
    FVDC_GEMINI_OUTPUT_USD_PER_MILLION: "2.5",
  });
  assert.equal(configured.openAiApiKey, "test-openai");
  assert.equal(configured.geminiApiKey, "test-gemini");
  assert.equal(configured.openAiInputCostPerMillionUsd, 0.4);
  assert.throws(() => loadWorkerConfig({ FVDC_OPENAI_INPUT_USD_PER_MILLION: "-1" }), /non-negative/);
});
