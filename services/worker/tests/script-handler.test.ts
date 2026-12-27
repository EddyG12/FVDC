import assert from "node:assert/strict";
import test from "node:test";
import { createScriptHandler } from "../src/script-handler.js";
import type { WorkerConfig } from "../src/config.js";
import type { WorkerRepository } from "../src/repository.js";
import type { ClaimedTask, ScriptOutputRecord } from "../src/types.js";

const workerConfig: WorkerConfig = {
  databaseUrl: "postgres://unused",
  workerId: "test-worker",
  pollIntervalMs: 1000,
  leaseSeconds: 30,
  concurrency: 1,
  enabled: true,
  aiPrimaryProvider: "openai",
  aiFallbackProvider: "gemini",
  aiSpendAlertThresholdsUsd: [10, 25, 50],
  openAiModel: "gpt-6-luna",
  geminiModel: "gemini-3.8-flash",
  openAiInputCostPerMillionUsd: 0.4,
  openAiOutputCostPerMillionUsd: 1.6,
  geminiInputCostPerMillionUsd: 0.3,
  geminiOutputCostPerMillionUsd: 2.5,
  imageGenerationEnabled: false,
  videoAssemblyEnabled: false,
  openAiImageModel: "gpt-image-1",
  supabaseUrl: "https://fvdc-test.supabase.co",
};

const task: ClaimedTask = {
  task_id: "11111111-1111-4111-8111-111111111111",
  run_id: "22222222-2222-4222-8222-222222222222",
  task_type: "script",
  position: 1,
  attempt_count: 1,
  max_attempts: 3,
  lease_token: "33333333-3333-4333-8333-333333333333",
  payload: { brief: "Create a short educational video for students." },
};

const existing: ScriptOutputRecord = {
  id: "44444444-4444-4444-8444-444444444444",
  task_id: task.task_id,
  run_id: task.run_id,
  owner_id: "55555555-5555-4555-8555-555555555555",
  content: "A previously generated and persisted script for the production run.",
  content_version: "a".repeat(64),
  provider: "openai",
  model: "gpt-6-luna",
  input_tokens: 100,
  output_tokens: 200,
  estimated_cost_usd: "0.0003",
  created_at: new Date(0).toISOString(),
};

test("reuses a persisted script on retry without making another provider call", async () => {
  const originalFetch = globalThis.fetch;
  let providerCalls = 0;
  globalThis.fetch = async () => {
    providerCalls += 1;
    throw new Error("provider should not be called for an existing script");
  };
  const repository = {
    getScriptOutput: async () => existing,
    saveScriptOutput: async () => { throw new Error("existing output must not be rewritten"); },
  } as unknown as WorkerRepository;
  try {
    const handler = createScriptHandler(repository, workerConfig, {
      primaryProvider: "openai",
      fallbackProvider: "gemini",
      openAiApiKey: "openai",
      geminiApiKey: "gemini",
      openAiModel: workerConfig.openAiModel,
      geminiModel: workerConfig.geminiModel,
      openAiInputCostPerMillionUsd: workerConfig.openAiInputCostPerMillionUsd,
      openAiOutputCostPerMillionUsd: workerConfig.openAiOutputCostPerMillionUsd,
      geminiInputCostPerMillionUsd: workerConfig.geminiInputCostPerMillionUsd,
      geminiOutputCostPerMillionUsd: workerConfig.geminiOutputCostPerMillionUsd,
    });
    const result = await handler({ task, signal: new AbortController().signal });
    assert.equal(providerCalls, 0);
    assert.equal(result?.contentVersion, existing.content_version);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
