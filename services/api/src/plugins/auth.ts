import type { FastifyReply, FastifyRequest } from "fastify";
import type { AppConfig } from "../config/env.js";
import { verifyAccessToken } from "../modules/supabase.js";

declare module "fastify" {
  interface FastifyRequest {
    userId: string | null;
    accessToken: string | null;
  }
}

export function registerAuthContext(app: import("fastify").FastifyInstance, config: AppConfig): void {
  app.decorateRequest("userId", null);
  app.decorateRequest("accessToken", null);

  app.addHook("preHandler", async (request: FastifyRequest, reply: FastifyReply) => {
    const requiresAuth = request.url.startsWith("/projects")
      || request.url.startsWith("/workflows")
      || request.url.startsWith("/workflow-runs");
    if (!requiresAuth) return;

    if (!config.supabaseUrl || !config.supabasePublishableKey) {
      return reply.code(503).send({ error: "Application data service is not configured." });
    }

    const authorization = request.headers.authorization;
    const match = typeof authorization === "string"
      ? /^Bearer\\s+(.+)$/i.exec(authorization)
      : null;

    if (!match?.[1]) {
      return reply.code(401).send({ error: "Authentication required." });
    }

    try {
      const userId = await verifyAccessToken(config, match[1]);
      if (!userId) {
        return reply.code(401).send({ error: "Invalid or expired access token." });
      }
      request.userId = userId;
      request.accessToken = match[1];
    } catch {
      return reply.code(503).send({ error: "Authentication service unavailable." });
    }
  });
}
