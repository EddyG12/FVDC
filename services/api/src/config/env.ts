export interface AppConfig {
  host: string;
  port: number;
  logLevel: string;
  supabaseUrl?: string;
  supabasePublishableKey?: string;
}

function readPort(value: string | undefined): number {
  if (!value) return 3000;

  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  return port;
}

function readSupabaseUrl(value: string): string {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(value);
  } catch {
    throw new Error("SUPABASE_URL must be a valid URL.");
  }

  if (parsedUrl.protocol !== "https:") {
    throw new Error("SUPABASE_URL must use HTTPS.");
  }

  if (
    !parsedUrl.hostname ||
    parsedUrl.username ||
    parsedUrl.password ||
    (parsedUrl.pathname !== "" && parsedUrl.pathname !== "/") ||
    parsedUrl.search ||
    parsedUrl.hash
  ) {
    throw new Error("SUPABASE_URL must be a project origin without credentials, path, query, or fragment.");
  }

  return parsedUrl.origin;
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
): AppConfig {
  const supabaseUrl = env.SUPABASE_URL?.trim();
  const supabasePublishableKey =
    env.SUPABASE_PUBLISHABLE_KEY?.trim() || env.SUPABASE_ANON_KEY?.trim();

  if (Boolean(supabaseUrl) !== Boolean(supabasePublishableKey)) {
    throw new Error(
      "SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (or legacy SUPABASE_ANON_KEY) must be configured together.",
    );
  }

  const normalizedSupabaseUrl = supabaseUrl
    ? readSupabaseUrl(supabaseUrl)
    : undefined;

  return {
    host: env.HOST?.trim() || "127.0.0.1",
    port: readPort(env.PORT),
    logLevel: env.LOG_LEVEL?.trim() || "info",
    ...(normalizedSupabaseUrl ? { supabaseUrl: normalizedSupabaseUrl } : {}),
    ...(supabasePublishableKey ? { supabasePublishableKey } : {}),
  };
}
