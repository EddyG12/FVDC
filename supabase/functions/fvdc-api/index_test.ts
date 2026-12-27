import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { createHandler } from "./index.ts";

const ENV = (name: string) => ({
  SUPABASE_URL: "https://fvdc-test.supabase.co",
  SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: "sb_publishable_test-key" }),
}[name]);

function response(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

Deno.test("health is public and does not call Supabase", async () => {
  const handler = createHandler(ENV, async () => {
    throw new Error("health must not call Supabase");
  });
  const result = await handler(new Request("https://example.test/functions/v1/fvdc-api/health"));
  assertEquals(result.status, 200);
  assertEquals(await result.json(), { data: { status: "ok", service: "fvdc-api" } });
});

Deno.test("protected routes require a bearer token", async () => {
  const handler = createHandler(ENV, async () => response({ id: "user-1" }));
  const result = await handler(new Request("https://example.test/functions/v1/fvdc-api/projects"));
  assertEquals(result.status, 401);
});

Deno.test("invalid tokens are rejected before querying project data", async () => {
  let calls = 0;
  const handler = createHandler(ENV, async () => {
    calls += 1;
    return response({ message: "invalid" }, 401);
  });
  const result = await handler(new Request("https://example.test/functions/v1/fvdc-api/projects", {
    headers: { authorization: "Bearer expired-token" },
  }));
  assertEquals(result.status, 401);
  assertEquals(calls, 1);
});

Deno.test("project creation uses the verified owner and forwards the user's JWT", async () => {
  const calls: Array<{ url: string; headers: Headers; body?: string }> = [];
  const handler = createHandler(ENV, async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, headers, body: typeof init?.body === "string" ? init.body : undefined });
    if (url.endsWith("/auth/v1/user")) return response({ id: "user-123" });
    return response([{ id: "project-1", owner_id: "user-123", name: "Demo" }], 201);
  });
  const result = await handler(new Request("https://example.test/functions/v1/fvdc-api/projects", {
    method: "POST",
    headers: { authorization: "Bearer valid-token", "content-type": "application/json" },
    body: JSON.stringify({ name: " Demo " }),
  }));
  assertEquals(result.status, 201);
  assertEquals(calls.length, 2);
  assertEquals(calls[1]?.headers.get("authorization"), "Bearer valid-token");
  assertEquals(calls[0]?.headers.get("apikey"), "sb_publishable_test-key");
  assertEquals(calls[1]?.headers.get("apikey"), "sb_publishable_test-key");
  assertEquals(JSON.parse(calls[1]?.body ?? "{}").owner_id, "user-123");
});

Deno.test("single publishable key remains supported for local compatibility", async () => {
  const handler = createHandler((name) => ({
    SUPABASE_URL: "https://fvdc-test.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_single-key",
  }[name]), async (_input, init) => {
    assertEquals(new Headers(init?.headers).get("apikey"), "sb_publishable_single-key");
    return response({ id: "user-123" });
  });
  const result = await handler(new Request("https://example.test/functions/v1/fvdc-api/projects", {
    headers: { authorization: "Bearer valid-token" },
  }));
  assertEquals(result.status, 200);
});

Deno.test("legacy anon key remains supported for older Supabase projects", async () => {
  const handler = createHandler((name) => ({
    SUPABASE_URL: "https://fvdc-test.supabase.co",
    SUPABASE_ANON_KEY: "legacy-anon-test-key",
  }[name]), async (_input, init) => {
    assertEquals(new Headers(init?.headers).get("apikey"), "legacy-anon-test-key");
    return response({ id: "user-123" });
  });
  const result = await handler(new Request("https://example.test/functions/v1/fvdc-api/projects", {
    headers: { authorization: "Bearer valid-token" },
  }));
  assertEquals(result.status, 200);
});

Deno.test("workflow creation enforces script and assembly approval boundaries", async () => {
  let rpcCalls = 0;
  const handler = createHandler(ENV, async (input) => {
    if (String(input).endsWith("/auth/v1/user")) return response({ id: "user-123" });
    rpcCalls += 1;
    return response({ id: "run-1" });
  });
  const result = await handler(new Request("https://example.test/functions/v1/fvdc-api/workflows", {
    method: "POST",
    headers: { authorization: "Bearer valid-token", "content-type": "application/json" },
    body: JSON.stringify({
      project_id: "11111111-1111-4111-8111-111111111111",
      idempotency_key: "idempotency-001",
      stages: ["voice", "assembly"],
      brief: "A sufficiently long brief for a video.",
    }),
  }));
  assertEquals(result.status, 400);
  assertEquals(rpcCalls, 0);
});

Deno.test("publication approval requires an explicit destination", async () => {
  const handler = createHandler(ENV, async (input) => {
    if (String(input).endsWith("/auth/v1/user")) return response({ id: "user-123" });
    throw new Error("approval RPC must not run");
  });
  const result = await handler(new Request("https://example.test/functions/v1/fvdc-api/workflow-runs/11111111-1111-4111-8111-111111111111/approvals", {
    method: "POST",
    headers: { authorization: "Bearer valid-token", "content-type": "application/json" },
    body: JSON.stringify({
      approval_type: "publication",
      content_version: "version-1",
      decision: "approved",
    }),
  }));
  assertEquals(result.status, 400);
  assertStringIncludes((await result.json()).error, "destination");
});

Deno.test("voice audio download returns WAV bytes only through the authenticated owner route", async () => {
  const wavHex = "524946462400000057415645" + "00".repeat(32);
  let storageUrl = "";
  const handler = createHandler(ENV, async (input, init) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) return response({ id: "user-123" });
    storageUrl = url;
    assertEquals(new Headers(init?.headers).get("authorization"), "Bearer valid-token");
    return response([{
      id: "voice-1",
      run_id: "11111111-1111-4111-8111-111111111111",
      source_script_version: "approved-v2",
      content_type: "audio/wav",
      file_name: "fvdc-narracion.wav",
      duration_seconds: 5,
      audio_bytes: `\\x${wavHex}`,
    }]);
  });
  const result = await handler(new Request(
    "https://example.test/functions/v1/fvdc-api/workflow-runs/11111111-1111-4111-8111-111111111111/voice",
    { headers: { authorization: "Bearer valid-token" } },
  ));
  assertEquals(result.status, 200);
  assertStringIncludes(storageUrl, "/rest/v1/workflow_voice_outputs?");
  const body = await result.json();
  assertEquals(body.data.source_script_version, "approved-v2");
  assertEquals(body.data.content_type, "audio/wav");
  assertEquals(atob(body.data.audio_base64).slice(0, 4), "RIFF");
});

Deno.test("voice audio route rejects malformed workflow identifiers", async () => {
  let storageCalls = 0;
  const handler = createHandler(ENV, async (input) => {
    if (String(input).endsWith("/auth/v1/user")) return response({ id: "user-123" });
    storageCalls += 1;
    return response([]);
  });
  const result = await handler(new Request(
    "https://example.test/functions/v1/fvdc-api/workflow-runs/not-a-uuid/voice",
    { headers: { authorization: "Bearer valid-token" } },
  ));
  assertEquals(result.status, 400);
  assertEquals(storageCalls, 0);
});

Deno.test("visual metadata is returned only through the authenticated owner query", async () => {
  const calls: string[] = [];
  const handler = createHandler(ENV, async (input, init) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) return response({ id: "user-123" });
    calls.push(url);
    assertEquals(new Headers(init?.headers).get("authorization"), "Bearer valid-token");
    if (url.includes("/rest/v1/workflow_approvals?")) {
      return response([{ content_version: "approved-v3", decision: "approved" }]);
    }
    return response([{
      id: "visual-1",
      run_id: "11111111-1111-4111-8111-111111111111",
      source_script_version: "approved-v3",
      scene_number: 1,
      heading: "Playa al amanecer",
      content_type: "image/png",
      file_name: "fvdc-escena-1.png",
      file_size_bytes: 512,
    }]);
  });
  const result = await handler(new Request(
    "https://example.test/functions/v1/fvdc-api/workflow-runs/11111111-1111-4111-8111-111111111111/visuals",
    { headers: { authorization: "Bearer valid-token" } },
  ));
  assertEquals(result.status, 200);
  assertEquals(calls.length, 2);
  assertStringIncludes(calls[1] ?? "", "/rest/v1/workflow_visual_outputs?");
  const body = await result.json();
  assertEquals(body.data[0].source_script_version, "approved-v3");
});

Deno.test("visual image route proxies private Storage bytes using the user's JWT", async () => {
  const runId = "11111111-1111-4111-8111-111111111111";
  const taskId = "22222222-2222-4222-8222-222222222222";
  const png = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
    0, 0, 0, 1, 0, 0, 0, 1,
  ]);
  const urls: string[] = [];
  const handler = createHandler(ENV, async (input, init) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) return response({ id: "user-123" });
    urls.push(url);
    assertEquals(new Headers(init?.headers).get("authorization"), "Bearer valid-token");
    if (url.includes("/rest/v1/workflow_approvals?")) {
      return response([{ content_version: "approved-v3", decision: "approved" }]);
    }
    if (url.includes("/rest/v1/workflow_visual_outputs?")) {
      return response([{
        storage_path: `${runId}/${taskId}/scene-1.png`,
        source_script_version: "approved-v3",
        content_type: "image/png",
        file_size_bytes: png.length,
      }]);
    }
    return new Response(png, { status: 200, headers: { "content-type": "image/png" } });
  });
  const result = await handler(new Request(
    `https://example.test/functions/v1/fvdc-api/workflow-runs/${runId}/visuals/1/image`,
    { headers: { authorization: "Bearer valid-token" } },
  ));
  assertEquals(result.status, 200);
  assertEquals(result.headers.get("content-type"), "image/png");
  assertEquals(urls.length, 3);
  assertStringIncludes(urls[2] ?? "", "/storage/v1/object/authenticated/fvdc-visuals/");
  assertEquals(new Uint8Array(await result.arrayBuffer()), png);
});

Deno.test("visual image route rejects invalid scene numbers before Storage access", async () => {
  let storageCalls = 0;
  const handler = createHandler(ENV, async (input) => {
    if (String(input).endsWith("/auth/v1/user")) return response({ id: "user-123" });
    storageCalls += 1;
    return response([]);
  });
  const result = await handler(new Request(
    "https://example.test/functions/v1/fvdc-api/workflow-runs/11111111-1111-4111-8111-111111111111/visuals/99/image",
    { headers: { authorization: "Bearer valid-token" } },
  ));
  assertEquals(result.status, 400);
  assertEquals(storageCalls, 0);
});


Deno.test("final video metadata is returned only for the latest approved script version", async () => {
  const runId = "11111111-1111-4111-8111-111111111111";
  let metadataQueries = 0;
  const handler = createHandler(ENV, async (input, init) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) return response({ id: "owner-1" });
    assertEquals(new Headers(init?.headers).get("authorization"), "Bearer valid-token");
    if (url.includes("/workflow_approvals?")) return response([
      { content_version: "approved-v4", decision: "approved" },
    ]);
    if (url.includes("/workflow_video_outputs?")) {
      metadataQueries += 1;
      return response([{
        id: "video-1", run_id: runId, source_script_version: "approved-v4",
        content_version: "a".repeat(64), content_type: "video/mp4",
        file_name: "fvdc-video-final.mp4", file_size_bytes: 4096, duration_seconds: 12.5,
      }]);
    }
    throw new Error("unexpected request " + url);
  });
  const result = await handler(new Request(
    "https://example.test/functions/v1/fvdc-api/workflow-runs/" + runId + "/video",
    { headers: { authorization: "Bearer valid-token" } },
  ));
  assertEquals(result.status, 200);
  assertEquals(metadataQueries, 1);
  const body = await result.json();
  assertEquals(body.data.content_version, "a".repeat(64));
});

Deno.test("final video file is streamed from private Storage with the user's JWT", async () => {
  const runId = "11111111-1111-4111-8111-111111111111";
  const taskId = "22222222-2222-4222-8222-222222222222";
  const video = new Uint8Array(2048);
  video.set(new TextEncoder().encode("ftyp"), 4);
  const calls: string[] = [];
  const handler = createHandler(ENV, async (input, init) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) return response({ id: "owner-1" });
    calls.push(url);
    assertEquals(new Headers(init?.headers).get("authorization"), "Bearer valid-token");
    if (url.includes("/workflow_approvals?")) {
      return response([{ content_version: "approved-v4", decision: "approved" }]);
    }
    if (url.includes("/workflow_video_outputs?")) {
      return response([{
        storage_path: runId + "/" + taskId + "/final.mp4",
        source_script_version: "approved-v4",
        content_type: "video/mp4",
        file_size_bytes: video.length,
      }]);
    }
    if (url.includes("/storage/v1/object/authenticated/fvdc-videos/")) {
      return new Response(video, { status: 200, headers: { "content-type": "video/mp4" } });
    }
    throw new Error("unexpected request " + url);
  });
  const result = await handler(new Request(
    "https://example.test/functions/v1/fvdc-api/workflow-runs/" + runId + "/video/file",
    { headers: { authorization: "Bearer valid-token" } },
  ));
  assertEquals(result.status, 200);
  assertEquals(result.headers.get("content-type"), "video/mp4");
  assertEquals(calls.length, 3);
  assertStringIncludes(calls[2] ?? "", "/storage/v1/object/authenticated/fvdc-videos/");
  assertEquals(new Uint8Array(await result.arrayBuffer()), video);
});
