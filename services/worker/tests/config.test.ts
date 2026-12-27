import test from "node:test";
import assert from "node:assert/strict";
import { loadWorkerConfig } from "../src/config.js";

test("worker defaults to disabled and uses safe lease defaults", () => {
  const config = loadWorkerConfig({});
  assert.equal(config.enabled, false);
  assert.equal(config.leaseSeconds, 60);
  assert.equal(config.concurrency, 2);
});

test("enabled worker requires a database connection string", () => {
  assert.throws(
    () => loadWorkerConfig({ FVDC_WORKER_ENABLED: "true" }),
    /FVDC_WORKER_DATABASE_URL is required/,
  );
});

test("worker rejects lease durations below the PostgreSQL contract minimum", () => {
  assert.throws(
    () => loadWorkerConfig({
      FVDC_WORKER_ENABLED: "true",
      FVDC_WORKER_DATABASE_URL: "postgresql://worker:placeholder@localhost/fvdc",
      FVDC_WORKER_LEASE_SECONDS: "10",
    }),
    /must be between 15 and 3600/,
  );
});

test("image generation stays disabled unless the explicit opt-in is true", () => {
  const config = loadWorkerConfig({
    OPENAI_API_KEY: "test-only-key",
    SUPABASE_URL: "https://fvdc-test.supabase.co",
    FVDC_STORAGE_SERVICE_ROLE_KEY: "test-only-storage-key",
  });
  assert.equal(config.imageGenerationEnabled, false);
});

test("image generation requires an explicit opt-in flag", () => {
  const config = loadWorkerConfig({
    OPENAI_API_KEY: "test-only-key",
    SUPABASE_URL: "https://fvdc-test.supabase.co",
    FVDC_STORAGE_SERVICE_ROLE_KEY: "test-only-storage-key",
    FVDC_IMAGE_GENERATION_ENABLED: "true",
  });
  assert.equal(config.imageGenerationEnabled, true);
  assert.equal(config.openAiImageModel, "gpt-image-1");
});


test("video assembly remains disabled unless explicitly enabled", () => {
  const defaults = loadWorkerConfig({
    SUPABASE_URL: "https://fvdc-test.supabase.co",
    FVDC_STORAGE_SERVICE_ROLE_KEY: "test-only-storage-key",
  });
  assert.equal(defaults.videoAssemblyEnabled, false);
  const enabled = loadWorkerConfig({
    SUPABASE_URL: "https://fvdc-test.supabase.co",
    FVDC_STORAGE_SERVICE_ROLE_KEY: "test-only-storage-key",
    FVDC_VIDEO_ASSEMBLY_ENABLED: "true",
  });
  assert.equal(enabled.videoAssemblyEnabled, true);
});
