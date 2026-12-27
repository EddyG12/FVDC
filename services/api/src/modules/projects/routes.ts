import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AppConfig } from "../../config/env.js";
import { supabaseRequest, type ProjectRecord } from "../supabase.js";

interface ProjectParams {
  id: string;
}

interface CreateProjectBody {
  name: string;
  description?: string;
}

interface UpdateProjectBody {
  name?: string;
  description?: string;
  status?: "active" | "archived";
}

function credentials(request: FastifyRequest): string {
  if (!request.accessToken) throw new Error("Missing authenticated request context.");
  return request.accessToken;
}

export async function registerProjectRoutes(
  app: FastifyInstance,
  config: AppConfig,
): Promise<void> {
  app.get("/projects", async (request, reply) => {
    try {
      const projects = await supabaseRequest<ProjectRecord[]>(
        config,
        credentials(request),
        "projects?select=id,owner_id,name,description,status,created_at,updated_at&order=updated_at.desc",
      );
      return reply.send({ data: projects });
    } catch {
      return reply.code(502).send({ error: "Could not load projects." });
    }
  });

  app.post<{ Body: CreateProjectBody }>("/projects", {
    schema: {
      body: {
        type: "object",
        additionalProperties: false,
        required: ["name"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 120 },
          description: { type: "string", maxLength: 2000 },
        },
      },
    },
  }, async (request, reply) => {
    const name = request.body.name.trim();
    if (!name) return reply.code(400).send({ error: "Project name cannot be empty." });

    try {
      const created = await supabaseRequest<ProjectRecord[]>(
        config,
        credentials(request),
        "projects?select=id,owner_id,name,description,status,created_at,updated_at",
        {
          method: "POST",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            name,
            description: request.body.description?.trim() ?? "",
            owner_id: request.userId,
          }),
        },
      );
      return reply.code(201).send({ data: created[0] });
    } catch {
      return reply.code(502).send({ error: "Could not create project." });
    }
  });

  app.get<{ Params: ProjectParams }>("/projects/:id", async (request, reply) => {
    try {
      const rows = await supabaseRequest<ProjectRecord[]>(
        config,
        credentials(request),
        `projects?select=id,owner_id,name,description,status,created_at,updated_at&id=eq.${encodeURIComponent(request.params.id)}&limit=1`,
      );
      if (!rows[0]) return reply.code(404).send({ error: "Project not found." });
      return reply.send({ data: rows[0] });
    } catch {
      return reply.code(502).send({ error: "Could not load project." });
    }
  });

  app.patch<{ Params: ProjectParams; Body: UpdateProjectBody }>("/projects/:id", {
    schema: {
      body: {
        type: "object",
        additionalProperties: false,
        minProperties: 1,
        properties: {
          name: { type: "string", minLength: 1, maxLength: 120 },
          description: { type: "string", maxLength: 2000 },
          status: { type: "string", enum: ["active", "archived"] },
        },
      },
    },
  }, async (request, reply) => {
    try {
      const body = { ...request.body };
      if (body.name !== undefined) {
        body.name = body.name.trim();
        if (!body.name) return reply.code(400).send({ error: "Project name cannot be empty." });
      }
      if (body.description !== undefined) body.description = body.description.trim();
      const rows = await supabaseRequest<ProjectRecord[]>(
        config,
        credentials(request),
        `projects?select=id,owner_id,name,description,status,created_at,updated_at&id=eq.${encodeURIComponent(request.params.id)}`,
        {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify(body),
        },
      );
      if (!rows[0]) return reply.code(404).send({ error: "Project not found." });
      return reply.send({ data: rows[0] });
    } catch {
      return reply.code(502).send({ error: "Could not update project." });
    }
  });

  app.delete<{ Params: ProjectParams }>("/projects/:id", async (request, reply) => {
    try {
      const rows = await supabaseRequest<ProjectRecord[]>(
        config,
        credentials(request),
        `projects?select=id&id=eq.${encodeURIComponent(request.params.id)}`,
        {
          method: "DELETE",
          headers: { Prefer: "return=representation" },
        },
      );
      if (!rows[0]) return reply.code(404).send({ error: "Project not found." });
      return reply.code(204).send();
    } catch {
      return reply.code(502).send({ error: "Could not delete project." });
    }
  });
}
