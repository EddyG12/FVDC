import assert from "node:assert/strict";
import test from "node:test";
import type { AppConfig } from "../src/config/env.js";
import { supabaseRequest, verifyAccessToken } from "../src/modules/supabase.js";

const config: AppConfig = {
  host: "127.0.0.1",
  port: 3000,
  logLevel: "info",
  supabaseUrl: "https://fvdc-test.supabase.co",
  supabasePublishableKey: "sb_publishable_test-key",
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

test("Supabase project requests send the publishable key and never follow redirects", async () => {
  await withFetchMock(async (input, init) => {
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    assert.equal(new Headers(init?.headers).get("apikey"), "sb_publishable_test-key");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer user-token");
    assert.equal(String(input), "https://fvdc-test.supabase.co/rest/v1/projects?select=id");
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

test("token verification sends the publishable key and returns the authenticated user", async () => {
  await withFetchMock(async (_input, init) => {
    assert.equal(new Headers(init?.headers).get("apikey"), "sb_publishable_test-key");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer user-token");
    return new Response(JSON.stringify({ id: "user-123" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }, async () => {
    assert.equal(await verifyAccessToken(config, "user-token"), "user-123");
  });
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

test("Supabase workflow RPC endpoints are allowed but arbitrary tables remain blocked", async () => {
  const requested: string[] = [];
  await withFetchMock(async (input, init) => {
    requested.push(String(input));
    assert.equal(init?.redirect, "error");
    return new Response(JSON.stringify({ id: "run-123" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }, async () => {
    const result = await supabaseRequest<{ id: string }>(
      config,
      "user-token",
      "rpc/fvdc_create_workflow_run",
      { method: "POST", body: JSON.stringify({ p_project_id: "project-1" }) },
    );
    assert.equal(result.id, "run-123");
    await assert.rejects(
      supabaseRequest(config, "user-token", "auth/v1/admin/users"),
      /Invalid Supabase project endpoint/,
    );
    await assert.rejects(
      supabaseRequest(config, "user-token", "workflow_secrets?select=*"),
      /Invalid Supabase project endpoint/,
    );
  });
  assert.equal(requested.length, 1);
  assert.equal(requested[0], "https://fvdc-test.supabase.co/rest/v1/rpc/fvdc_create_workflow_run");
});
