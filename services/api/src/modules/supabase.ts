import type { AppConfig } from "../config/env.js";

export interface ProjectRecord {
  id: string;
  owner_id: string;
  name: string;
  description: string;
  status: "active" | "archived";
  created_at: string;
  updated_at: string;
}

const REQUEST_TIMEOUT_MS = 10_000;
const ALLOWED_DATA_ENDPOINTS = new Set([
  "/rest/v1/projects",
  "/rest/v1/workflows",
  "/rest/v1/workflow_runs",
  "/rest/v1/workflow_tasks",
  "/rest/v1/workflow_events",
  "/rest/v1/workflow_approvals",
  "/rest/v1/workflow_script_outputs",
  "/rest/v1/workflow_idempotency",
  "/rest/v1/rpc/fvdc_create_workflow_run",
  "/rest/v1/rpc/fvdc_submit_workflow_approval",
  "/rest/v1/rpc/fvdc_request_script_revision",
]);

function configuredProjectUrl(config: AppConfig): string {
  if (!config.supabaseUrl || !config.supabasePublishableKey) {
    throw new Error("Supabase is not configured.");
  }
  return config.supabaseUrl;
}

function dataEndpoint(baseUrl: string, path: string): URL {
  if (!path || path.startsWith("/") || path.includes("\\")) {
    throw new Error("Invalid Supabase project endpoint.");
  }

  const endpoint = new URL(path, `${baseUrl}/rest/v1/`);
  if (
    endpoint.origin !== baseUrl ||
    !ALLOWED_DATA_ENDPOINTS.has(endpoint.pathname) ||
    endpoint.hash
  ) {
    throw new Error("Invalid Supabase project endpoint.");
  }

  return endpoint;
}

export async function verifyAccessToken(
  config: AppConfig,
  token: string,
): Promise<string | null> {
  if (!config.supabaseUrl || !config.supabasePublishableKey || !token.trim()) return null;

  const response = await fetch(`${config.supabaseUrl}/auth/v1/user`, {
    method: "GET",
    headers: {
      apikey: config.supabasePublishableKey,
      authorization: `Bearer ${token}`,
      accept: "application/json",
    },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) return null;

  let user: { id?: unknown };
  try {
    user = (await response.json()) as { id?: unknown };
  } catch {
    return null;
  }

  return typeof user.id === "string" && user.id.length > 0 ? user.id : null;
}

export async function supabaseRequest<T>(
  config: AppConfig,
  token: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const baseUrl = configuredProjectUrl(config);
  if (!token.trim()) throw new Error("A user access token is required.");

  const endpoint = dataEndpoint(baseUrl, path);
  const headers = new Headers(init.headers);
  headers.set("apikey", config.supabasePublishableKey!);
  headers.set("authorization", `Bearer ${token}`);
  headers.set("accept", "application/json");
  if (init.body !== undefined) headers.set("content-type", "application/json");

  const response = await fetch(endpoint, {
    ...init,
    headers,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Supabase request failed with HTTP ${response.status}.`);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
