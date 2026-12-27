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
