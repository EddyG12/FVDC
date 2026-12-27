import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";
import { loadConfig, type AppConfig } from "./config/env.js";

export async function startServer(
  config: AppConfig = loadConfig(),
): Promise<FastifyInstance> {
  const app = buildApp(config);

  try {
    await app.listen({
      host: config.host,
      port: config.port,
    });
    return app;
  } catch (error) {
    app.log.error(error);
    await app.close();
    throw error;
  }
}
