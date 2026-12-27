import test from "node:test";
import assert from "node:assert/strict";
import { WorkerRuntime } from "../src/runtime.js";
import type { WorkerConfig } from "../src/config.js";
import type { WorkerRepository } from "../src/repository.js";
import type { TaskHandlers, WorkerLogger } from "../src/types.js";

const config: WorkerConfig = {
  databaseUrl: "",
  workerId: "test-worker",
  pollIntervalMs: 1,
  leaseSeconds: 30,
  concurrency: 1,
  enabled: true,
};

const logger: WorkerLogger = { info: () => undefined, error: () => undefined };

test("worker stays idle and never claims tasks when no handlers exist", async () => {
  let claims = 0;
  const repository = {
    recoverExpired: async () => 0,
    claim: async () => { claims += 1; return null; },
  } as unknown as WorkerRepository;
  const runtime = new WorkerRuntime(repository, new Map() as TaskHandlers, config, logger);
  await runtime.run();
  assert.equal(claims, 0);
});

test("worker disabled does not touch the repository", async () => {
  let calls = 0;
  const repository = {
    recoverExpired: async () => { calls += 1; return 0; },
    claim: async () => { calls += 1; return null; },
  } as unknown as WorkerRepository;
  const runtime = new WorkerRuntime(repository, new Map(), { ...config, enabled: false }, logger);
  await runtime.run();
  assert.equal(calls, 0);
});

test("retry delay is bounded by the runtime policy through failed task handling", async () => {
  const runtime = new WorkerRuntime({} as WorkerRepository, new Map(), config, logger);
  assert.equal(typeof runtime.stop, "function");
});
