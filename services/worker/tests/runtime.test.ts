import test from "node:test";
import assert from "node:assert/strict";
import { retryDelaySeconds, WorkerRuntime } from "../src/runtime.js";
import type { WorkerConfig } from "../src/config.js";
import type { WorkerRepository } from "../src/repository.js";
import type { WorkerLogger } from "../src/types.js";

const config: WorkerConfig = {
  databaseUrl: "",
  workerId: "test-worker",
  pollIntervalMs: 1,
  leaseSeconds: 30,
  concurrency: 1,
  enabled: true,
  aiPrimaryProvider: "openai",
  aiFallbackProvider: "gemini",
  aiSpendAlertThresholdsUsd: [10, 25, 50],
  openAiModel: "gpt-6-luna",
  geminiModel: "gemini-3.8-flash",
  openAiInputCostPerMillionUsd: 0,
  openAiOutputCostPerMillionUsd: 0,
  geminiInputCostPerMillionUsd: 0,
  geminiOutputCostPerMillionUsd: 0,
  imageGenerationEnabled: false,
  videoAssemblyEnabled: false,
  openAiImageModel: "gpt-image-1",
  supabaseUrl: "https://fvdc-test.supabase.co",
};
const logger: WorkerLogger = { info: () => undefined, error: () => undefined };

test("idle worker stays alive without claiming work until stopped", async () => {
  let calls = 0;
  const repository = {
    recoverExpired: async () => { calls += 1; return 0; },
    claim: async () => { calls += 1; return null; },
  } as unknown as WorkerRepository;
  const runtime = new WorkerRuntime(repository, new Map(), config, logger);
  const running = runtime.run();
  runtime.stop();
  await running;
  assert.equal(calls, 0);
});

test("disabled worker does not touch the repository", async () => {
  let calls = 0;
  const repository = {
    recoverExpired: async () => { calls += 1; return 0; },
    claim: async () => { calls += 1; return null; },
  } as unknown as WorkerRepository;
  const runtime = new WorkerRuntime(repository, new Map(), { ...config, enabled: false }, logger);
  await runtime.run();
  assert.equal(calls, 0);
});

test("retry delay grows exponentially and is capped at fifteen minutes", () => {
  assert.equal(retryDelaySeconds(1), 30);
  assert.equal(retryDelaySeconds(2), 60);
  assert.equal(retryDelaySeconds(20), 900);
});
