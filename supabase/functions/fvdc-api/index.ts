type JsonObject = Record<string, unknown>;
type Fetcher = typeof fetch;

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_VISUAL_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const WORKFLOW_STAGES = new Set(["script", "voice", "visuals", "assembly"]);
const APPROVAL_TYPES = new Set(["script", "final_video", "publication"]);

interface RuntimeConfig {
  supabaseUrl: string;
  publishableKey: string;
}

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
};
function json(data: unknown, status = 200, extraHeaders: HeadersInit = {}): Response {
  return new Response(status === 204 ? null : JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS_HEADERS, ...extraHeaders },
  });
}

function error(message: string, status: number): Response {
  return json({ error: message }, status);
}

function readConfig(env: (name: string) => string | undefined): RuntimeConfig | null {
  const supabaseUrl = env("SUPABASE_URL")?.trim().replace(/\/$/, "");
  let namedPublishableKey: string | undefined;
  const namedKeysValue = env("SUPABASE_PUBLISHABLE_KEYS");
  if (namedKeysValue) {
    try {
      const namedKeys: unknown = JSON.parse(namedKeysValue);
      if (namedKeys !== null && typeof namedKeys === "object" && !Array.isArray(namedKeys)) {
        const defaultKey = (namedKeys as Record<string, unknown>).default;
        if (typeof defaultKey === "string" && defaultKey.trim()) {
          namedPublishableKey = defaultKey.trim();
        }
      }
    } catch {
      // Fall back to single-key and legacy runtime variables for older projects.
    }
  }
  const publishableKey = namedPublishableKey
    || env("SUPABASE_PUBLISHABLE_KEY")?.trim()
    || env("SUPABASE_ANON_KEY")?.trim();
  if (!supabaseUrl || !publishableKey) return null;

  try {
    const parsed = new URL(supabaseUrl);
    if (parsed.protocol !== "https:" || parsed.origin !== supabaseUrl
      || parsed.username || parsed.password || parsed.pathname !== "/"
      || parsed.search || parsed.hash) return null;
  } catch {
    return null;
  }
  return { supabaseUrl, publishableKey };
}

async function supabaseFetch(
  config: RuntimeConfig,
  accessToken: string,
  path: string,
  fetcher: Fetcher,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("apikey", config.publishableKey);
  headers.set("authorization", `Bearer ${accessToken}`);
  headers.set("accept", "application/json");
  if (init.body !== undefined) headers.set("content-type", "application/json");

  return await fetcher(`${config.supabaseUrl}/rest/v1/${path}`, {
    ...init,
    headers,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

async function latestApprovedScriptVersion(
  config: RuntimeConfig,
  accessToken: string,
  runId: string,
  fetcher: Fetcher,
): Promise<string | null> {
  const response = await supabaseFetch(config, accessToken,
    "workflow_approvals?select=content_version,decision&run_id=eq."
    + encodeURIComponent(runId) + "&approval_type=eq.script&order=decided_at.desc,id.desc&limit=1",
    fetcher);
  if (!response.ok) throw new Error("Could not verify the latest script approval.");
  const rows = await response.json() as Array<Record<string, unknown>>;
  const latest = rows[0];
  return latest?.decision === "approved" && typeof latest.content_version === "string"
    ? latest.content_version
    : null;
}

async function readBytesLimited(response: Response, maximumBytes: number): Promise<Uint8Array | null> {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

async function parseBody(request: Request): Promise<JsonObject | null> {
  try {
    const value: unknown = await request.json();
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? value as JsonObject
      : null;
  } catch {
    return null;
  }
}

function hasOnlyKeys(value: JsonObject, allowed: string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

async function route(
  request: Request,
  config: RuntimeConfig,
  accessToken: string,
  fetcher: Fetcher,
  userId: string,
): Promise<Response> {
  const url = new URL(request.url);
  const prefix = "/functions/v1/fvdc-api";
  const path = url.pathname.startsWith(prefix)
    ? url.pathname.slice(prefix.length) || "/"
    : url.pathname;

  if (request.method === "GET" && path === "/health") {
    return json({ data: { status: "ok", service: "fvdc-api" } });
  }

  if (path === "/projects" && request.method === "GET") {
    try {
      const response = await supabaseFetch(config, accessToken,
        "projects?select=id,owner_id,name,description,status,created_at,updated_at&order=updated_at.desc", fetcher);
      if (!response.ok) return error("Could not load projects.", 502);
      return json({ data: await response.json() });
    } catch {
      return error("Could not load projects.", 502);
    }
  }

  if (path === "/projects" && request.method === "POST") {
    const body = await parseBody(request);
    if (!body || !hasOnlyKeys(body, ["name", "description"])
      || typeof body.name !== "string" || body.name.trim().length < 1
      || body.name.trim().length > 120
      || (body.description !== undefined && (typeof body.description !== "string" || body.description.length > 2000))) {
      return error("Invalid project details.", 400);
    }
    try {
      const response = await supabaseFetch(config, accessToken,
        "projects?select=id,owner_id,name,description,status,created_at,updated_at", fetcher, {
          method: "POST",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            name: body.name.trim(),
            description: typeof body.description === "string" ? body.description.trim() : "",
            owner_id: userId,
          }),
        });
      if (!response.ok) return error("Could not create project.", 502);
      const rows = await response.json() as unknown[];
      return json({ data: rows[0] ?? null }, 201);
    } catch {
      return error("Could not create project.", 502);
    }
  }

  const projectMatch = /^\/projects\/([^/]+)$/.exec(path);
  if (projectMatch) {
    const projectId = decodeURIComponent(projectMatch[1]);
    if (request.method === "GET") {
      try {
        const response = await supabaseFetch(config, accessToken,
          `projects?select=id,owner_id,name,description,status,created_at,updated_at&id=eq.${encodeURIComponent(projectId)}&limit=1`, fetcher);
        if (!response.ok) return error("Could not load project.", 502);
        const rows = await response.json() as unknown[];
        return rows[0] ? json({ data: rows[0] }) : error("Project not found.", 404);
      } catch {
        return error("Could not load project.", 502);
      }
    }

    if (request.method === "PATCH") {
      const body = await parseBody(request);
      if (!body || Object.keys(body).length === 0
        || !hasOnlyKeys(body, ["name", "description", "status"])
        || (body.name !== undefined && (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 120))
        || (body.description !== undefined && (typeof body.description !== "string" || body.description.length > 2000))
        || (body.status !== undefined && body.status !== "active" && body.status !== "archived")) {
        return error("Invalid project details.", 400);
      }
      const update: JsonObject = { ...body };
      if (typeof update.name === "string") update.name = update.name.trim();
      if (typeof update.description === "string") update.description = update.description.trim();
      try {
        const response = await supabaseFetch(config, accessToken,
          `projects?select=id,owner_id,name,description,status,created_at,updated_at&id=eq.${encodeURIComponent(projectId)}`, fetcher, {
            method: "PATCH",
            headers: { Prefer: "return=representation" },
            body: JSON.stringify(update),
          });
        if (!response.ok) return error("Could not update project.", 502);
        const rows = await response.json() as unknown[];
        return rows[0] ? json({ data: rows[0] }) : error("Project not found.", 404);
      } catch {
        return error("Could not update project.", 502);
      }
    }

    if (request.method === "DELETE") {
      try {
        const response = await supabaseFetch(config, accessToken,
          `projects?select=id&id=eq.${encodeURIComponent(projectId)}`, fetcher, {
            method: "DELETE",
            headers: { Prefer: "return=representation" },
          });
        if (!response.ok) return error("Could not delete project.", 502);
        const rows = await response.json() as unknown[];
        return rows[0] ? json(null, 204) : error("Project not found.", 404);
      } catch {
        return error("Could not delete project.", 502);
      }
    }
  }

  const workflowStatusMatch = /^\\/workflow-runs\\/([^/]+)\\/status$/.exec(path);
  if (workflowStatusMatch && request.method === "GET") {
    const runId = decodeURIComponent(workflowStatusMatch[1]);
    if (!UUID_PATTERN.test(runId)) return error("Invalid workflow run id.", 400);
    const encodedRunId = encodeURIComponent(runId);
    try {
      const [runResponse, taskResponse, eventResponse, approvalResponse] = await Promise.all([
        supabaseFetch(config, accessToken, "workflow_runs?select=id,workflow_id,project_id,status,correlation_id,created_at,updated_at&id=eq." + encodedRunId + "&limit=1", fetcher),
        supabaseFetch(config, accessToken, "workflow_tasks?select=id,task_type,position,status,attempt_count,max_attempts,available_at,updated_at,completed_at,last_error&run_id=eq." + encodedRunId + "&order=position.asc", fetcher),
        supabaseFetch(config, accessToken, "workflow_events?select=id,event_type,payload,created_at&run_id=eq." + encodedRunId + "&order=created_at.asc&limit=200", fetcher),
        supabaseFetch(config, accessToken, "workflow_approvals?select=id,approval_type,content_version,decision,destination,decided_at,created_at&run_id=eq." + encodedRunId + "&order=created_at.asc", fetcher),
      ]);
      if (!runResponse.ok || !taskResponse.ok || !eventResponse.ok || !approvalResponse.ok) {
        return error("Could not load workflow progress.", 502);
      }
      const [runs, tasks, events, approvals] = await Promise.all([
        runResponse.json(), taskResponse.json(), eventResponse.json(), approvalResponse.json(),
      ]) as [Array<Record<string, unknown>>, unknown[], unknown[], unknown[]];
      if (!runs[0]) return error("Workflow run not found.", 404);
      return json({ data: { run: runs[0], tasks, events, approvals } });
    } catch {
      return error("Could not load workflow progress.", 502);
    }
  }

  if (path === "/workflows" && request.method === "GET") {
    try {
      const response = await supabaseFetch(config, accessToken,
        "workflow_runs?select=id,workflow_id,project_id,status,correlation_id,created_at,updated_at&order=created_at.desc", fetcher);
      if (!response.ok) return error("Could not load workflows.", 502);
      return json({ data: await response.json() });
    } catch {
      return error("Could not load workflows.", 502);
    }
  }

  if (path === "/workflows" && request.method === "POST") {
    const body = await parseBody(request);
    if (!body || !hasOnlyKeys(body, ["project_id", "idempotency_key", "stages", "brief"])
      || typeof body.project_id !== "string" || !UUID_PATTERN.test(body.project_id)
      || typeof body.idempotency_key !== "string" || body.idempotency_key.length < 8 || body.idempotency_key.length > 160
      || typeof body.brief !== "string" || body.brief.trim().length < 10 || body.brief.trim().length > 5000
      || !Array.isArray(body.stages) || body.stages.length !== 4
      || !body.stages.every((stage) => typeof stage === "string" && WORKFLOW_STAGES.has(stage))
      || new Set(body.stages).size !== body.stages.length) {
      return error("Invalid workflow details.", 400);
    }
    const stages = body.stages as string[];
    if (stages.some((stage, index) => stage !== ["script", "voice", "visuals", "assembly"][index])) {
      return error("FVDC requires the complete production sequence: script, voice, visuals, assembly.", 400);
    }

    try {
      const response = await supabaseFetch(config, accessToken, "rpc/fvdc_create_workflow_run", fetcher, {
        method: "POST",
        body: JSON.stringify({
          p_project_id: body.project_id,
          p_idempotency_key: body.idempotency_key,
          p_stages: stages,
          p_brief: body.brief.trim(),
        }),
      });
      if (!response.ok) return error("Could not create workflow run. Verify the migration and project ownership.", 502);
      return json({ data: await response.json() }, 201);
    } catch {
      return error("Could not create workflow run. Verify the migration and project ownership.", 502);
    }
  }

  const voiceMatch = /^\/workflow-runs\/([^/]+)\/voice$/.exec(path);
  if (voiceMatch && request.method === "GET") {
    const runId = decodeURIComponent(voiceMatch[1]);
    if (!UUID_PATTERN.test(runId)) return error("Invalid workflow run id.", 400);
    try {
      const storagePath = "workflow_voice_outputs?select=id,run_id,source_script_version,content_type,file_name,duration_seconds,audio_bytes&run_id=eq."
        + encodeURIComponent(runId) + "&order=created_at.desc&limit=1";
      const response = await supabaseFetch(config, accessToken, storagePath, fetcher);
      if (!response.ok) return error("Could not load the generated narration audio.", 502);
      const rows = await response.json() as Array<Record<string, unknown>>;
      const output = rows[0];
      if (!output) return json({ data: null });
      const encoded = output.audio_bytes;
      if (typeof encoded !== "string" || !encoded.startsWith("\\x")) {
        return error("Stored narration audio is invalid.", 502);
      }
      const hex = encoded.slice(2);
      if (hex.length < 88 || hex.length > 16 * 1024 * 1024 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
        return error("Stored narration audio is invalid.", 502);
      }
      const chunks: string[] = [];
      for (let index = 0; index < hex.length; index += 8192) {
        const part = hex.slice(index, index + 8192);
        let binary = "";
        for (let offset = 0; offset < part.length; offset += 2) {
          binary += String.fromCharCode(Number.parseInt(part.slice(offset, offset + 2), 16));
        }
        chunks.push(binary);
      }
      const binary = chunks.join("");
      if (binary.slice(0, 4) !== "RIFF" || binary.slice(8, 12) !== "WAVE") {
        return error("Stored narration audio is invalid.", 502);
      }
      return json({ data: {
        id: output.id,
        run_id: output.run_id,
        source_script_version: output.source_script_version,
        content_type: output.content_type,
        file_name: output.file_name,
        duration_seconds: output.duration_seconds,
        audio_base64: btoa(binary),
      } });
    } catch {
      return error("Could not load the generated narration audio.", 502);
    }
  }

  const visualsMatch = /^\/workflow-runs\/([^/]+)\/visuals$/.exec(path);
  if (visualsMatch && request.method === "GET") {
    const runId = decodeURIComponent(visualsMatch[1]);
    if (!UUID_PATTERN.test(runId)) return error("Invalid workflow run id.", 400);
    try {
      const approvedVersion = await latestApprovedScriptVersion(config, accessToken, runId, fetcher);
      if (!approvedVersion) return json({ data: [] });
      const response = await supabaseFetch(config, accessToken,
        "workflow_visual_outputs?select=id,run_id,source_script_version,scene_number,heading,content_type,file_name,file_size_bytes,created_at&run_id=eq."
        + encodeURIComponent(runId) + "&source_script_version=eq." + encodeURIComponent(approvedVersion)
        + "&order=scene_number.asc", fetcher);
      if (!response.ok) return error("Could not load generated scene images.", 502);
      return json({ data: await response.json() });
    } catch {
      return error("Could not load generated scene images.", 502);
    }
  }

  const visualImageMatch = /^\/workflow-runs\/([^/]+)\/visuals\/(\d+)\/image$/.exec(path);
  if (visualImageMatch && request.method === "GET") {
    const runId = decodeURIComponent(visualImageMatch[1]);
    const sceneNumber = Number(visualImageMatch[2]);
    if (!UUID_PATTERN.test(runId) || !Number.isSafeInteger(sceneNumber)
      || sceneNumber < 1 || sceneNumber > 8) return error("Invalid visual scene reference.", 400);
    try {
      const approvedVersion = await latestApprovedScriptVersion(config, accessToken, runId, fetcher);
      if (!approvedVersion) return error("Scene image not found.", 404);
      const metadataResponse = await supabaseFetch(config, accessToken,
        "workflow_visual_outputs?select=storage_path,source_script_version,content_type,file_size_bytes&run_id=eq."
        + encodeURIComponent(runId) + "&scene_number=eq." + sceneNumber
        + "&source_script_version=eq." + encodeURIComponent(approvedVersion) + "&limit=1", fetcher);
      if (!metadataResponse.ok) return error("Could not load the scene image.", 502);
      const rows = await metadataResponse.json() as Array<Record<string, unknown>>;
      const output = rows[0];
      if (!output) return error("Scene image not found.", 404);
      if (output.source_script_version !== approvedVersion) return error("Scene image not found.", 404);
      const storagePath = output.storage_path;
      if (typeof storagePath !== "string"
        || !new RegExp(`^${runId}/[0-9a-f-]{36}/scene-${sceneNumber}\\.png$`, "i").test(storagePath)
        || output.content_type !== "image/png"
        || typeof output.file_size_bytes !== "number"
        || output.file_size_bytes < 24 || output.file_size_bytes > MAX_VISUAL_BYTES) {
        return error("Stored scene image metadata is invalid.", 502);
      }
      const encodedPath = storagePath.split("/").map(encodeURIComponent).join("/");
      const imageResponse = await fetcher(
        `${config.supabaseUrl}/storage/v1/object/authenticated/fvdc-visuals/${encodedPath}`,
        {
          headers: {
            apikey: config.publishableKey,
            authorization: `Bearer ${accessToken}`,
            accept: "image/png",
          },
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        },
      );
      if (!imageResponse.ok) return error("Could not retrieve the private scene image.", imageResponse.status === 404 ? 404 : 502);
      const bytes = new Uint8Array(await imageResponse.arrayBuffer());
      if (bytes.length < 24 || bytes.length > MAX_VISUAL_BYTES
        || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) {
        return error("Stored scene image is invalid.", 502);
      }
      return new Response(bytes, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "content-type": "image/png",
          "content-length": String(bytes.length),
          "cache-control": "private, no-store",
          "x-content-type-options": "nosniff",
        },
      });
    } catch {
      return error("Could not load the private scene image.", 502);
    }
  }


  const videoMatch = /^\/workflow-runs\/([^/]+)\/video$/.exec(path);
  if (videoMatch && request.method === "GET") {
    const runId = decodeURIComponent(videoMatch[1]);
    if (!UUID_PATTERN.test(runId)) return error("Invalid workflow run id.", 400);
    try {
      const approvedVersion = await latestApprovedScriptVersion(config, accessToken, runId, fetcher);
      if (!approvedVersion) return json({ data: null });
      const response = await supabaseFetch(config, accessToken,
        "workflow_video_outputs?select=id,run_id,source_script_version,content_version,content_type,file_name,file_size_bytes,duration_seconds,created_at&run_id=eq."
        + encodeURIComponent(runId) + "&source_script_version=eq." + encodeURIComponent(approvedVersion) + "&order=created_at.desc&limit=1", fetcher);
      if (!response.ok) return error("Could not load the final video.", 502);
      const rows = await response.json() as Array<Record<string, unknown>>;
      const output = rows[0];
      if (!output) return json({ data: null });
      if (output.content_type !== "video/mp4" || typeof output.content_version !== "string"
        || !/^[0-9a-f]{64}$/i.test(output.content_version)
        || typeof output.file_size_bytes !== "number" || output.file_size_bytes < 1024
        || output.file_size_bytes > MAX_VIDEO_BYTES
        || typeof output.duration_seconds !== "number" || output.duration_seconds <= 0 || output.duration_seconds > 900)
        return error("Stored final video metadata is invalid.", 502);
      return json({ data: output });
    } catch { return error("Could not load the final video.", 502); }
  }

  const videoFileMatch = /^\/workflow-runs\/([^/]+)\/video\/file$/.exec(path);
  if (videoFileMatch && request.method === "GET") {
    const runId = decodeURIComponent(videoFileMatch[1]);
    if (!UUID_PATTERN.test(runId)) return error("Invalid workflow run id.", 400);
    try {
      const approvedVersion = await latestApprovedScriptVersion(config, accessToken, runId, fetcher);
      if (!approvedVersion) return error("Final video not found.", 404);
      const metadataResponse = await supabaseFetch(config, accessToken,
        "workflow_video_outputs?select=storage_path,source_script_version,content_type,file_size_bytes&run_id=eq."
        + encodeURIComponent(runId) + "&source_script_version=eq." + encodeURIComponent(approvedVersion) + "&order=created_at.desc&limit=1", fetcher);
      if (!metadataResponse.ok) return error("Could not load final video metadata.", 502);
      const rows = await metadataResponse.json() as Array<Record<string, unknown>>;
      const output = rows[0];
      if (!output || output.source_script_version !== approvedVersion) return error("Final video not found.", 404);
      const storagePath = output.storage_path;
      if (typeof storagePath !== "string" || !new RegExp("^" + runId + "/[0-9a-f-]{36}/final\\.mp4$", "i").test(storagePath)
        || output.content_type !== "video/mp4" || typeof output.file_size_bytes !== "number"
        || output.file_size_bytes < 1024 || output.file_size_bytes > MAX_VIDEO_BYTES)
        return error("Stored final video metadata is invalid.", 502);
      const encodedPath = storagePath.split("/").map(encodeURIComponent).join("/");
      const response = await fetcher(config.supabaseUrl + "/storage/v1/object/authenticated/fvdc-videos/" + encodedPath, {
        headers: { apikey: config.publishableKey, authorization: "Bearer " + accessToken, accept: "video/mp4" },
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) return error("Could not retrieve the private final video.", response.status === 404 ? 404 : 502);
      const bytes = await readBytesLimited(response, MAX_VIDEO_BYTES);
      if (!bytes || bytes.length < 1024 || new TextDecoder().decode(bytes.slice(4, 8)) !== "ftyp")
        return error("Stored final video is invalid.", 502);
      return new Response(bytes.buffer as ArrayBuffer, { status: 200, headers: { ...CORS_HEADERS, "content-type": "video/mp4",
        "content-length": String(bytes.length), "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
    } catch { return error("Could not load the private final video.", 502); }
  }

  const scriptMatch = /^\/workflow-runs\/([^/]+)\/script$/.exec(path);
  if (scriptMatch && request.method === "GET") {
    const runId = decodeURIComponent(scriptMatch[1]);
    if (!UUID_PATTERN.test(runId)) return error("Invalid workflow run id.", 400);
    try {
      const response = await supabaseFetch(config, accessToken,
        `workflow_script_outputs?select=id,run_id,content,content_version,provider,model,created_at&run_id=eq.${runId}&order=created_at.desc&limit=1`, fetcher);
      if (!response.ok) return error("Could not load the generated script.", 502);
      const rows = await response.json() as unknown[];
      return json({ data: rows[0] ?? null });
    } catch {
      return error("Could not load the generated script.", 502);
    }
  }

  const revisionMatch = /^\/workflow-runs\/([^/]+)\/script\/revisions$/.exec(path);
  if (revisionMatch && request.method === "POST") {
    const runId = decodeURIComponent(revisionMatch[1]);
    if (!UUID_PATTERN.test(runId)) return error("Invalid workflow run id.", 400);
    try {
      const response = await supabaseFetch(config, accessToken, "rpc/fvdc_request_script_revision", fetcher, {
        method: "POST",
        body: JSON.stringify({ p_run_id: runId }),
      });
      if (!response.ok) {
        return error("A script revision can be requested only after the latest script version is rejected.", 409);
      }
      return json({ data: await response.json() }, 202);
    } catch {
      return error("A script revision can be requested only after the latest script version is rejected.", 409);
    }
  }

  const approvalMatch = /^\/workflow-runs\/([^/]+)\/approvals$/.exec(path);
  if (approvalMatch && request.method === "POST") {
    const runId = decodeURIComponent(approvalMatch[1]);
    if (!UUID_PATTERN.test(runId)) return error("Invalid workflow run id.", 400);
    const body = await parseBody(request);
    if (!body || !hasOnlyKeys(body, ["approval_type", "content_version", "decision", "destination"])
      || typeof body.approval_type !== "string" || !APPROVAL_TYPES.has(body.approval_type)
      || typeof body.content_version !== "string" || body.content_version.length < 1 || body.content_version.length > 160
      || (body.decision !== "approved" && body.decision !== "rejected")
      || (body.destination !== undefined && (typeof body.destination !== "string" || body.destination.length > 300))) {
      return error("Invalid approval details.", 400);
    }
    if (body.approval_type === "publication" && (typeof body.destination !== "string" || !body.destination.trim())) {
      return error("Publication approval requires an explicit destination.", 400);
    }
    try {
      const response = await supabaseFetch(config, accessToken, "rpc/fvdc_submit_workflow_approval", fetcher, {
        method: "POST",
        body: JSON.stringify({
          p_run_id: runId,
          p_approval_type: body.approval_type,
          p_content_version: body.content_version,
          p_decision: body.decision,
          p_destination: body.destination ?? null,
        }),
      });
      if (!response.ok) return error("Approval could not be recorded for this workflow state.", 409);
      return json({ data: await response.json() }, 201);
    } catch {
      return error("Approval could not be recorded for this workflow state.", 409);
    }
  }

  return error("Not found.", 404);
}

async function authenticatedUser(
  config: RuntimeConfig,
  accessToken: string,
  fetcher: Fetcher,
): Promise<{ id: string }> {
  const response = await fetcher(`${config.supabaseUrl}/auth/v1/user`, {
    headers: {
      apikey: config.publishableKey,
      authorization: `Bearer ${accessToken}`,
      accept: "application/json",
    },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error("INVALID_ACCESS_TOKEN");
    throw new Error("AUTH_SERVICE_UNAVAILABLE");
  }
  const user = await response.json() as { id?: unknown };
  if (typeof user.id !== "string" || !user.id) throw new Error("Invalid user identity.");
  return { id: user.id };
}

export function createHandler(
  env: (name: string) => string | undefined,
  fetcher: Fetcher = fetch,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    const corsHeaders = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
      "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });

    const path = new URL(request.url).pathname;
    if (request.method === "GET" && (path === "/health" || path.endsWith("/fvdc-api/health"))) {
      return json({ data: { status: "ok", service: "fvdc-api" } }, 200);
    }

    const config = readConfig(env);
    if (!config) return error("FVDC API is not configured.", 503);

    const authorization = request.headers.get("authorization");
    const match = authorization ? /^Bearer\s+(.+)$/i.exec(authorization) : null;
    if (!match?.[1]) return error("Authentication required.", 401);

    let user: { id: string };
    try {
      user = await authenticatedUser(config, match[1], fetcher);
    } catch (authError) {
      return authError instanceof Error && authError.message === "AUTH_SERVICE_UNAVAILABLE"
        ? error("Authentication service unavailable.", 503)
        : error("Invalid or expired access token.", 401);
    }

    const response = await route(request, config, match[1], fetcher, user.id);
    const headers = new Headers(response.headers);
    Object.entries(CORS_HEADERS).forEach(([key, value]) => headers.set(key, value));
    return new Response(response.body, { status: response.status, headers });
  };
}

const handler = createHandler((name) => Deno.env.get(name));
if (import.meta.main) Deno.serve(handler);
