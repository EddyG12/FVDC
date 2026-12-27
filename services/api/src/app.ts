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

// Vercel detects src/app.ts as the Fastify entry point and expects an app instance.
const app = buildApp();

export default app;
