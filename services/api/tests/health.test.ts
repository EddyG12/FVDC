import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";

test("GET /health returns service status", async () => {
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
