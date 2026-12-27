export interface AppConfig {
  host: string;
  port: number;
  logLevel: string;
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
  return {
    host: env.HOST?.trim() || "127.0.0.1",
    port: readPort(env.PORT),
    logLevel: env.LOG_LEVEL?.trim() || "info",
  };
}
