import assert from "node:assert/strict";
import test from "node:test";
import type { AppConfig } from "../src/config/env.js";
import { supabaseRequest, verifyAccessToken } from "../src/modules/supabase.js";

const config: AppConfig = {
  host: "127.0.0.1",
  port: 3000,
  logLevel: "info",
  supabaseUrl: "https://fvdc-test.supabase.co",
  supabaseAnonKey: "test-anon-key",
};

async function withFetchMock(
  implementation: typeof fetch,
  run: () => Promise<void>,
): Promise<void> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = implementation;
  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("Supabase project requests reject absolute and out-of-scope endpoints", async () => {
  let called = false;
  await withFetchMock(async () => {
    called = true;
    return new Response("unexpected");
  }, async () => {
    await assert.rejects(
      supabaseRequest(config, "user-token", "https://attacker.example/steal"),
      /Invalid Supabase project endpoint/,
    );
    await assert.rejects(
      supabaseRequest(config, "user-token", "../auth/v1/admin"),
      /Invalid Supabase project endpoint/,
    );
    await assert.rejects(
      supabaseRequest(config, "user-token", "/rest/v1/projects"),
      /Invalid Supabase project endpoint/,
    );
  });
  assert.equal(called, false);
});

test("Supabase project requests never follow redirects", async () => {
  await withFetchMock(async (_input, init) => {
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    return new Response("[]", {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }, async () => {
    const result = await supabaseRequest<unknown[]>(config, "user-token", "projects?select=id");
    assert.deepEqual(result, []);
  });
});

test("Supabase project requests reject missing user tokens", async () => {
  await assert.rejects(
    supabaseRequest(config, " ", "projects?select=id"),
    /user access token is required/,
  );
});

test("token verification treats malformed auth responses as invalid", async () => {
  await withFetchMock(async () => new Response("{not-json", {
    status: 200,
    headers: { "content-type": "application/json" },
  }), async () => {
    assert.equal(await verifyAccessToken(config, "user-token"), null);
  });
});

test("token verification rejects empty tokens without making a request", async () => {
  let called = false;
  await withFetchMock(async () => {
    called = true;
    return new Response(null, { status: 200 });
  }, async () => {
    assert.equal(await verifyAccessToken(config, " "), null);
  });
  assert.equal(called, false);
});
