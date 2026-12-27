import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ACCESS_TOKEN = "fvdc-test-access-token";
const PUBLISHABLE_KEY = "sb_publishable_test-key";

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

function app() {
  return buildApp({
    host: "127.0.0.1",
    port: 3000,
    logLevel: "info",
    supabaseUrl: "https://fvdc-test.supabase.co",
    supabasePublishableKey: PUBLISHABLE_KEY,
  });
}


test("workflow progress returns owner-scoped run, tasks, events, and approvals", async () => {
  const requested: string[] = [];
  await withFetchMock(async (input) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) return jsonResponse({ id: USER_ID });
    requested.push(url);
    if (url.includes("workflow_runs?")) return jsonResponse([{ id: "33333333-3333-4333-8333-333333333333", status: "running" }]);
    if (url.includes("workflow_tasks?")) return jsonResponse([{ task_type: "voice", status: "completed", position: 2 }]);
    if (url.includes("workflow_events?")) return jsonResponse([{ event_type: "task.completed" }]);
    if (url.includes("workflow_approvals?")) return jsonResponse([{ approval_type: "script", decision: "approved" }]);
    return jsonResponse([], 404);
  }, async () => {
    const server = app();
    try {
      const response = await server.inject({
        method: "GET",
        url: "/workflow-runs/33333333-3333-4333-8333-333333333333/status",
        headers: { authorization: `Bearer ${ACCESS_TOKEN}` },
      });
      assert.equal(response.statusCode, 200);
      assert.equal(response.json().data.run.status, "running");
      assert.equal(response.json().data.tasks[0].task_type, "voice");
      assert.equal(response.json().data.events[0].event_type, "task.completed");
      assert.equal(response.json().data.approvals[0].decision, "approved");
      assert.equal(requested.length, 4);
      assert.ok(requested.every((url) => url.includes("33333333-3333-4333-8333-333333333333")));
    } finally {
      await server.close();
    }
  });
});

test("workflow endpoints require a bearer token", async () => {
  const server = app();
  try {
    const response = await server.inject({ method: "GET", url: "/workflows" });
    assert.equal(response.statusCode, 401);
    assert.deepEqual(response.json(), { error: "Authentication required." });
  } finally {
    await server.close();
  }
});

test("workflow creation validates stage names before calling Supabase", async () => {
  let rpcCalled = false;
  await withFetchMock(async (input) => {
    if (String(input).endsWith("/auth/v1/user")) return jsonResponse({ id: USER_ID });
    rpcCalled = true;
    return jsonResponse({});
  }, async () => {
    const server = app();
    try {
      const response = await server.inject({
        method: "POST",
        url: "/workflows",
        headers: { authorization: `Bearer ${ACCESS_TOKEN}` },
        payload: {
          project_id: "22222222-2222-4222-8222-222222222222",
          idempotency_key: "request-0001",
          stages: ["script", "publish_now"],
        },
      });
      assert.equal(response.statusCode, 400);
      assert.equal(rpcCalled, false);
    } finally {
      await server.close();
    }
  });
});

test("workflow creation rejects sequences that bypass mandatory approval gates", async () => {
  let rpcCalled = false;
  await withFetchMock(async (input) => {
    if (String(input).endsWith("/auth/v1/user")) return jsonResponse({ id: USER_ID });
    rpcCalled = true;
    return jsonResponse({});
  }, async () => {
    const invalidStages = [
      ["voice", "assembly"],
      ["script", "voice"],
      ["script", "assembly"],
      ["script", "voice", "assembly"],
      ["assembly", "script"],
      ["script", "visuals", "voice", "assembly"],
    ];

    for (const stages of invalidStages) {
      const server = app();
      try {
        const response = await server.inject({
          method: "POST",
          url: "/workflows",
          headers: { authorization: `Bearer ${ACCESS_TOKEN}` },
          payload: {
            project_id: "22222222-2222-4222-8222-222222222222",
            idempotency_key: "request-0002",
            stages,
          },
        });
        assert.equal(response.statusCode, 400, `expected rejection for ${stages.join(",")}`);
      } finally {
        await server.close();
      }
    }
  });
  assert.equal(rpcCalled, false);
});

test("workflow creation calls the transactional RPC with the verified user token", async () => {
  const calls: Array<{ url: string; headers: Headers; body: string }> = [];
  await withFetchMock(async (input, init) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) return jsonResponse({ id: USER_ID });
    calls.push({
      url,
      headers: new Headers(init?.headers),
      body: String(init?.body),
    });
    return jsonResponse({
      id: "33333333-3333-4333-8333-333333333333",
      status: "queued",
    });
  }, async () => {
    const server = app();
    try {
      const response = await server.inject({
        method: "POST",
        url: "/workflows",
        headers: { authorization: `Bearer ${ACCESS_TOKEN}` },
        payload: {
          project_id: "22222222-2222-4222-8222-222222222222",
          idempotency_key: "request-0001",
          stages: ["script", "voice", "visuals", "assembly"],
          brief: "Create a concise educational video about ocean conservation for young adults.",
        },
      });
      assert.equal(response.statusCode, 201);
      assert.equal(calls.length, 1);
      assert.equal(calls[0]?.url, "https://fvdc-test.supabase.co/rest/v1/rpc/fvdc_create_workflow_run");
      assert.equal(calls[0]?.headers.get("authorization"), `Bearer ${ACCESS_TOKEN}`);
      assert.equal(calls[0]?.headers.get("apikey"), PUBLISHABLE_KEY);
      assert.deepEqual(JSON.parse(calls[0]?.body ?? "{}"), {
        p_project_id: "22222222-2222-4222-8222-222222222222",
        p_idempotency_key: "request-0001",
        p_stages: ["script", "voice", "visuals", "assembly"],
        p_brief: "Create a concise educational video about ocean conservation for young adults.",
      });
    } finally {
      await server.close();
    }
  });
});

test("workflow creation rejects a blank production brief before calling Supabase", async () => {
  let rpcCalled = false;
  await withFetchMock(async (input) => {
    if (String(input).endsWith("/auth/v1/user")) return jsonResponse({ id: USER_ID });
    rpcCalled = true;
    return jsonResponse({});
  }, async () => {
    const server = app();
    try {
      const response = await server.inject({
        method: "POST",
        url: "/workflows",
        headers: { authorization: `Bearer ${ACCESS_TOKEN}` },
        payload: {
          project_id: "22222222-2222-4222-8222-222222222222",
          idempotency_key: "request-brief-01",
          stages: ["script", "assembly"],
          brief: "          ",
        },
      });
      assert.equal(response.statusCode, 400);
      assert.equal(rpcCalled, false);
    } finally {
      await server.close();
    }
  });
});

test("publication approval requires an explicit destination", async () => {
  let rpcCalled = false;
  await withFetchMock(async (input) => {
    if (String(input).endsWith("/auth/v1/user")) return jsonResponse({ id: USER_ID });
    rpcCalled = true;
    return jsonResponse({});
  }, async () => {
    const server = app();
    try {
      const response = await server.inject({
        method: "POST",
        url: "/workflow-runs/33333333-3333-4333-8333-333333333333/approvals",
        headers: { authorization: `Bearer ${ACCESS_TOKEN}` },
        payload: {
          approval_type: "publication",
          content_version: "sha256:content-version-1",
          decision: "approved",
        },
      });
      assert.equal(response.statusCode, 400);
      assert.equal(rpcCalled, false);
    } finally {
      await server.close();
    }
  });
});

test("script output is returned only through the authenticated owner-scoped Supabase request", async () => {
  const calls: Array<{ url: string; headers: Headers }> = [];
  await withFetchMock(async (input, init) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) return jsonResponse({ id: USER_ID });
    calls.push({ url, headers: new Headers(init?.headers) });
    return jsonResponse([{
      id: "44444444-4444-4444-8444-444444444444",
      run_id: "33333333-3333-4333-8333-333333333333",
      content: "A generated script for the authenticated project owner.",
      content_version: "a".repeat(64),
      provider: "openai",
      model: "gpt-4.1-mini",
    }]);
  }, async () => {
    const server = app();
    try {
      const response = await server.inject({
        method: "GET",
        url: "/workflow-runs/33333333-3333-4333-8333-333333333333/script",
        headers: { authorization: `Bearer ${ACCESS_TOKEN}` },
      });
      assert.equal(response.statusCode, 200);
      assert.equal(response.json().data.provider, "openai");
      assert.equal(response.json().data.content_version, "a".repeat(64));
      assert.equal(calls.length, 1);
      assert.match(calls[0]?.url ?? "", /workflow_script_outputs/);
      assert.equal(calls[0]?.headers.get("authorization"), `Bearer ${ACCESS_TOKEN}`);
      assert.equal(calls[0]?.headers.get("apikey"), PUBLISHABLE_KEY);
    } finally {
      await server.close();
    }
  });
});


test("script revision requests call the owner-authenticated RPC", async () => {
  const calls: Array<{ url: string; headers: Headers; body: string }> = [];
  await withFetchMock(async (input, init) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) return jsonResponse({ id: USER_ID });
    calls.push({
      url,
      headers: new Headers(init?.headers),
      body: String(init?.body),
    });
    return jsonResponse({
      run_id: "33333333-3333-4333-8333-333333333333",
      task_id: "66666666-6666-4666-8666-666666666666",
      revision: 2,
      status: "pending",
    });
  }, async () => {
    const server = app();
    try {
      const response = await server.inject({
        method: "POST",
        url: "/workflow-runs/33333333-3333-4333-8333-333333333333/script/revisions",
        headers: { authorization: `Bearer ${ACCESS_TOKEN}` },
      });
      assert.equal(response.statusCode, 202);
      assert.equal(response.json().data.revision, 2);
      assert.equal(calls.length, 1);
      assert.equal(calls[0]?.url, "https://fvdc-test.supabase.co/rest/v1/rpc/fvdc_request_script_revision");
      assert.equal(calls[0]?.headers.get("authorization"), `Bearer ${ACCESS_TOKEN}`);
      assert.equal(calls[0]?.headers.get("apikey"), PUBLISHABLE_KEY);
      assert.deepEqual(JSON.parse(calls[0]?.body ?? "{}"), {
        p_run_id: "33333333-3333-4333-8333-333333333333",
      });
    } finally {
      await server.close();
    }
  });
});

test("script revision endpoint rejects requests when the database gate is not satisfied", async () => {
  await withFetchMock(async (input) => {
    if (String(input).endsWith("/auth/v1/user")) return jsonResponse({ id: USER_ID });
    return jsonResponse({ message: "latest_script_decision_must_be_rejected" }, 409);
  }, async () => {
    const server = app();
    try {
      const response = await server.inject({
        method: "POST",
        url: "/workflow-runs/33333333-3333-4333-8333-333333333333/script/revisions",
        headers: { authorization: `Bearer ${ACCESS_TOKEN}` },
      });
      assert.equal(response.statusCode, 409);
      assert.deepEqual(response.json(), {
        error: "A script revision can be requested only after the latest script version is rejected.",
      });
    } finally {
      await server.close();
    }
  });
});
