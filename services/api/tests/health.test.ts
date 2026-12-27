import assert from "node:assert/strict";
import test from "node:test";
import vercelApp, { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";

test("default Fastify export serves the health endpoint", async () => {
  const response = await vercelApp.inject({
    method: "GET",
    url: "/health",
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), {
    status: "ok",
    service: "fvdc-api",
  });

  await vercelApp.close();
});

test("GET /health returns service status from a separately built app", async () => {
  const app = buildApp();

  try {
    const response = await app.inject({
      method: "GET",
      url: "/health",
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      status: "ok",
      service: "fvdc-api",
    });
  } finally {
    await app.close();
  }
});

test("loadConfig uses safe local defaults", () => {
  assert.deepEqual(loadConfig({}), {
    host: "127.0.0.1",
    port: 3000,
    logLevel: "info",
  });
});

test("loadConfig rejects invalid ports", () => {
  assert.throws(
    () => loadConfig({ PORT: "70000" }),
    /PORT must be an integer/,
  );
});

test("loadConfig requires Supabase URL and publishable key together", () => {
  assert.throws(
    () => loadConfig({ SUPABASE_URL: "https://fvdc-test.supabase.co" }),
    /must be configured together/,
  );
});

test("loadConfig rejects insecure Supabase URLs", () => {
  assert.throws(
    () => loadConfig({
      SUPABASE_URL: "http://fvdc-test.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
    }),
    /must use HTTPS/,
  );
});

test("loadConfig rejects Supabase URLs with a path, query, or fragment", () => {
  for (const url of [
    "https://fvdc-test.supabase.co/rest/v1",
    "https://fvdc-test.supabase.co/?apikey=unexpected",
    "https://fvdc-test.supabase.co/#fragment",
    "https://user:password@fvdc-test.supabase.co",
  ]) {
    assert.throws(
      () => loadConfig({
        SUPABASE_URL: url,
        SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
      }),
      /project origin/,
    );
  }
});

test("loadConfig removes a trailing slash from the Supabase URL", () => {
  assert.equal(
    loadConfig({
      SUPABASE_URL: "https://fvdc-test.supabase.co/",
      SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
    }).supabaseUrl,
    "https://fvdc-test.supabase.co",
  );
});

test("loadConfig does not consume a service-role key", () => {
  const config = loadConfig({
    SUPABASE_URL: "https://fvdc-test.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
    SUPABASE_SECRET_KEY: "must-not-be-used",
  });

  assert.equal("serviceRoleKey" in config, false);
  assert.deepEqual(Object.keys(config).sort(), [
    "host",
    "logLevel",
    "port",
    "supabasePublishableKey",
    "supabaseUrl",
  ]);
});
