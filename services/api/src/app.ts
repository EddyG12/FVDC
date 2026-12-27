import type { IncomingMessage, ServerResponse } from "node:http";
import Fastify, { type FastifyInstance } from "fastify";
import { loadConfig, type AppConfig } from "./config/env.js";
import { registerAuthContext } from "./plugins/auth.js";
import { registerProjectRoutes } from "./modules/projects/routes.js";
import { registerWorkflowRoutes } from "./modules/workflows/routes.js";

export function buildApp(config: AppConfig = loadConfig()): FastifyInstance {
  const app = Fastify({
    logger: false,
  });

  app.get("/health", async () => ({
    status: "ok",
    service: "fvdc-api",
  }));

  registerAuthContext(app, config);
  void registerProjectRoutes(app, config);
  void registerWorkflowRoutes(app, config);

  return app;
}

const app = buildApp();
let appReady: Promise<void> | undefined;

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  appReady ??= app.ready();
  await appReady;
  app.server.emit("request", request, response);
}
