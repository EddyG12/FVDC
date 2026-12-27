export interface AppConfig {
  host: string;
  port: number;
  logLevel: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
}

function readPort(value: string | undefined): number {
  if (!value) return 3000;

  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  return port;
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
): AppConfig {
  const supabaseUrl = env.SUPABASE_URL?.trim();
  const supabaseAnonKey = env.SUPABASE_ANON_KEY?.trim();

  if (Boolean(supabaseUrl) !== Boolean(supabaseAnonKey)) {
    throw new Error("SUPABASE_URL and SUPABASE_ANON_KEY must be configured together.");
  }

  if (supabaseUrl) {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(supabaseUrl);
    } catch {
      throw new Error("SUPABASE_URL must be a valid URL.");
    }
    if (parsedUrl.protocol !== "https:") {
      throw new Error("SUPABASE_URL must use HTTPS.");
    }
  }

  const normalizedSupabaseUrl = supabaseUrl?.endsWith("/")
    ? supabaseUrl.slice(0, -1)
    : supabaseUrl;

  return {
    host: env.HOST?.trim() || "127.0.0.1",
    port: readPort(env.PORT),
    logLevel: env.LOG_LEVEL?.trim() || "info",
    ...(normalizedSupabaseUrl ? { supabaseUrl: normalizedSupabaseUrl } : {}),
    ...(supabaseAnonKey ? { supabaseAnonKey } : {}),
  };
}
