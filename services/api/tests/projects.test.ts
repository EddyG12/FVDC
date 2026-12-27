import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";

test("project endpoints require configured authentication", async () => {
  const app = buildApp({
    host: "127.0.0.1",
    port: 3000,
    logLevel: "info",
  });

  try {
    const response = await app.inject({
      method: "GET",
      url: "/projects",
    });

    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.json(), {
      error: "Project service is not configured.",
    });
  } finally {
    await app.close();
  }
});

test("project endpoints reject requests without a bearer token", async () => {
  const app = buildApp({
    host: "127.0.0.1",
    port: 3000,
    logLevel: "info",
    supabaseUrl: "https://fvdc-test.supabase.co",
    supabaseAnonKey: "test-anon-key",
  });

  try {
    const response = await app.inject({
      method: "GET",
      url: "/projects",
    });

    assert.equal(response.statusCode, 401);
    assert.deepEqual(response.json(), {
      error: "Authentication required.",
    });
  } finally {
    await app.close();
  }
});
