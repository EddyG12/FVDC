import assert from "node:assert/strict";
import test from "node:test";
import vercelHandler, { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";

test("default export is a Vercel-compatible HTTP handler", () => {
  assert.equal(typeof vercelHandler, "function");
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

test("loadConfig disables Supabase when only the project URL is present", () => {
  assert.deepEqual(loadConfig({
    SUPABASE_URL: "https://fvdc-test.supabase.co",
  }), {
    host: "127.0.0.1",
    port: 3000,
    logLevel: "info",
  });
});

test("loadConfig disables Supabase when only a publishable key is present", () => {
  assert.deepEqual(loadConfig({
    SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
  }), {
    host: "127.0.0.1",
    port: 3000,
    logLevel: "info",
  });
});

test("health remains available while protected services report incomplete Supabase configuration", async () => {
  const app = buildApp(loadConfig({
    SUPABASE_URL: "https://fvdc-test.supabase.co",
  }));

  try {
    const healthResponse = await app.inject({
      method: "GET",
      url: "/health",
    });
    const projectsResponse = await app.inject({
      method: "GET",
      url: "/projects",
    });

    assert.equal(healthResponse.statusCode, 200);
    assert.deepEqual(healthResponse.json(), {
      status: "ok",
      service: "fvdc-api",
    });
    assert.equal(projectsResponse.statusCode, 503);
    assert.deepEqual(projectsResponse.json(), {
      error: "Project service is not configured.",
    });
  } finally {
    await app.close();
  }
});

test("loadConfig rejects invalid ports", () => {
  assert.throws(
    () => loadConfig({ PORT: "70000" }),
    /PORT must be an integer/,
  );
});

test("loadConfig rejects insecure Supabase URLs when both settings are present", () => {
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
