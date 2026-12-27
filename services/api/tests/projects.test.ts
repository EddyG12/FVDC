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
    supabasePublishableKey: "sb_publishable_test-key",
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

const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";
const TEST_TOKEN = "valid-test-access-token";
const TEST_PUBLISHABLE_KEY = "sb_publishable_test-key";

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

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function configuredApp() {
  return buildApp({
    host: "127.0.0.1",
    port: 3000,
    logLevel: "info",
    supabaseUrl: "https://fvdc-test.supabase.co",
    supabasePublishableKey: TEST_PUBLISHABLE_KEY,
  });
}

test("project endpoints reject an invalid token without querying project data", async () => {
  let calls = 0;

  await withFetchMock(async () => {
    calls += 1;
    return new Response(null, { status: 401 });
  }, async () => {
    const app = configuredApp();
    try {
      const response = await app.inject({
        method: "GET",
        url: "/projects",
        headers: { authorization: `Bearer ${TEST_TOKEN}` },
      });

      assert.equal(response.statusCode, 401);
      assert.deepEqual(response.json(), {
        error: "Invalid or expired access token.",
      });
      assert.equal(calls, 1);
    } finally {
      await app.close();
    }
  });
});

test("project listing forwards the verified user's token to Supabase", async () => {
  const calls: Array<{ url: string; headers: Headers }> = [];

  await withFetchMock(async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, headers });

    if (url.endsWith("/auth/v1/user")) {
      return jsonResponse({ id: TEST_USER_ID });
    }

    return jsonResponse([]);
  }, async () => {
    const app = configuredApp();
    try {
      const response = await app.inject({
        method: "GET",
        url: "/projects",
        headers: { authorization: `Bearer ${TEST_TOKEN}` },
      });

      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.json(), { data: [] });
      assert.equal(calls.length, 2);
      assert.equal(calls[0]?.headers.get("authorization"), `Bearer ${TEST_TOKEN}`);
      assert.equal(calls[1]?.headers.get("authorization"), `Bearer ${TEST_TOKEN}`);
      assert.equal(calls[0]?.headers.get("apikey"), TEST_PUBLISHABLE_KEY);
      assert.equal(calls[1]?.headers.get("apikey"), TEST_PUBLISHABLE_KEY);
      assert.match(calls[1]?.url ?? "", /\/rest\/v1\/projects\?/);
    } finally {
      await app.close();
    }
  });
});

test("project creation derives owner_id from the verified identity", async () => {
  let insertedBody: Record<string, unknown> | undefined;

  await withFetchMock(async (input, init) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) {
      return jsonResponse({ id: TEST_USER_ID });
    }

    insertedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return jsonResponse([{
      id: "22222222-2222-4222-8222-222222222222",
      owner_id: TEST_USER_ID,
      name: "Proyecto de prueba",
      description: "",
      status: "active",
      created_at: "2026-12-27T00:00:00.000Z",
      updated_at: "2026-12-27T00:00:00.000Z",
    }], 201);
  }, async () => {
    const app = configuredApp();
    try {
      const response = await app.inject({
        method: "POST",
        url: "/projects",
        headers: { authorization: `Bearer ${TEST_TOKEN}` },
        payload: { name: "  Proyecto de prueba  " },
      });

      assert.equal(response.statusCode, 201);
      assert.equal(insertedBody?.owner_id, TEST_USER_ID);
      assert.equal(insertedBody?.name, "Proyecto de prueba");
    } finally {
      await app.close();
    }
  });
});

test("project creation rejects a whitespace-only name", async () => {
  let projectRequestMade = false;

  await withFetchMock(async (input) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return jsonResponse({ id: TEST_USER_ID });
    }
    projectRequestMade = true;
    return jsonResponse([]);
  }, async () => {
    const app = configuredApp();
    try {
      const response = await app.inject({
        method: "POST",
        url: "/projects",
        headers: { authorization: `Bearer ${TEST_TOKEN}` },
        payload: { name: "   " },
      });

      assert.equal(response.statusCode, 400);
      assert.equal(projectRequestMade, false);
    } finally {
      await app.close();
    }
  });
});
