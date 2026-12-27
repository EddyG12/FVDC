import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AppConfig } from "../../config/env.js";
import { isApprovalType } from "../orchestrator/state.js";
import { supabaseRequest } from "../supabase.js";

interface CreateWorkflowBody {
  project_id: string;
  idempotency_key: string;
  stages: string[];
  brief: string;
}

interface ApprovalBody {
  approval_type: string;
  content_version: string;
  decision: "approved" | "rejected";
  destination?: string;
}

interface RunParams {
  id: string;
}

function token(request: FastifyRequest): string {
  if (!request.accessToken) throw new Error("Missing authenticated request context.");
  return request.accessToken;
}

export async function registerWorkflowRoutes(
  app: FastifyInstance,
  config: AppConfig,
): Promise<void> {
  app.get("/workflows", async (request, reply) => {
    try {
      const runs = await supabaseRequest<unknown[]>(
        config,
        token(request),
        "workflow_runs?select=id,workflow_id,project_id,status,correlation_id,created_at,updated_at&order=created_at.desc",
      );
      return reply.send({ data: runs });
    } catch {
      return reply.code(502).send({ error: "Could not load workflows." });
    }
  });

  app.get<{ Params: RunParams }>("/workflow-runs/:id/status", {
    schema: {
      params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    },
  }, async (request, reply) => {
    try {
      const accessToken = token(request);
      const runId = encodeURIComponent(request.params.id);
      const [runs, tasks, events, approvals] = await Promise.all([
        supabaseRequest<Array<Record<string, unknown>>>(config, accessToken, "workflow_runs?select=id,workflow_id,project_id,status,correlation_id,created_at,updated_at&id=eq." + runId + "&limit=1"),
        supabaseRequest<Array<Record<string, unknown>>>(config, accessToken, "workflow_tasks?select=id,task_type,position,status,attempt_count,max_attempts,available_at,updated_at,completed_at,last_error&run_id=eq." + runId + "&order=position.asc"),
        supabaseRequest<Array<Record<string, unknown>>>(config, accessToken, "workflow_events?select=id,event_type,payload,created_at&run_id=eq." + runId + "&order=created_at.asc&limit=200"),
        supabaseRequest<Array<Record<string, unknown>>>(config, accessToken, "workflow_approvals?select=id,approval_type,content_version,decision,destination,decided_at,created_at&run_id=eq." + runId + "&order=created_at.asc"),
      ]);
      if (!runs[0]) return reply.code(404).send({ error: "Workflow run not found." });
      return reply.send({ data: { run: runs[0], tasks, events, approvals } });
    } catch {
      return reply.code(502).send({ error: "Could not load workflow progress." });
    }
  });

  app.get<{ Params: RunParams }>("/workflow-runs/:id/script", {
    schema: {
      params: {
        type: "object",
        required: ["id"],
        properties: { id: { type: "string", format: "uuid" } },
      },
    },
  }, async (request, reply) => {
    try {
      const outputs = await supabaseRequest<Array<Record<string, unknown>>>(
        config,
        token(request),
        `workflow_script_outputs?select=id,run_id,content,content_version,provider,model,created_at&run_id=eq.${request.params.id}&order=created_at.desc&limit=1`,
      );
      return reply.send({ data: outputs[0] ?? null });
    } catch {
      return reply.code(502).send({ error: "Could not load the generated script." });
    }
  });

  app.post<{ Params: RunParams }>("/workflow-runs/:id/script/revisions", {
    schema: {
      params: {
        type: "object",
        required: ["id"],
        properties: { id: { type: "string", format: "uuid" } },
      },
    },
  }, async (request, reply) => {
    try {
      const revision = await supabaseRequest<Record<string, unknown>>(
        config,
        token(request),
        "rpc/fvdc_request_script_revision",
        {
          method: "POST",
          body: JSON.stringify({ p_run_id: request.params.id }),
        },
      );
      return reply.code(202).send({ data: revision });
    } catch {
      return reply.code(409).send({
        error: "A script revision can be requested only after the latest script version is rejected.",
      });
    }
  });

  app.post<{ Body: CreateWorkflowBody }>("/workflows", {
    schema: {
      body: {
        type: "object",
        additionalProperties: false,
        required: ["project_id", "idempotency_key", "stages", "brief"],
        properties: {
          project_id: { type: "string", format: "uuid" },
          idempotency_key: { type: "string", minLength: 8, maxLength: 160 },
          brief: { type: "string", minLength: 10, maxLength: 5000 },
          stages: {
            type: "array",
            minItems: 4,
            maxItems: 4,
            uniqueItems: true,
            items: { type: "string", enum: ["script", "voice", "visuals", "assembly"] },
          },
        },
      },
    },
  }, async (request, reply) => {
    const stages = request.body.stages;
    if (request.body.brief.trim().length < 10 || request.body.brief.trim().length > 5000) {
      return reply.code(400).send({ error: "Production brief must contain between 10 and 5000 non-whitespace characters." });
    }
    const canonicalStages = ["script", "voice", "visuals", "assembly"];
    if (stages.length !== canonicalStages.length
      || stages.some((stage, index) => stage !== canonicalStages[index])) {
      return reply.code(400).send({ error: "FVDC requires the complete production sequence: script, voice, visuals, assembly." });
    }

    try {
      const run = await supabaseRequest<Record<string, unknown>>(
        config,
        token(request),
        "rpc/fvdc_create_workflow_run",
        {
          method: "POST",
          body: JSON.stringify({
            p_project_id: request.body.project_id,
            p_idempotency_key: request.body.idempotency_key,
            p_stages: request.body.stages,
            p_brief: request.body.brief.trim(),
          }),
        },
      );
      return reply.code(201).send({ data: run });
    } catch {
      return reply.code(502).send({ error: "Could not create workflow run. Verify the migration and project ownership." });
    }
  });

  app.post<{ Params: RunParams; Body: ApprovalBody }>("/workflow-runs/:id/approvals", {
    schema: {
      params: {
        type: "object",
        required: ["id"],
        properties: { id: { type: "string", format: "uuid" } },
      },
      body: {
        type: "object",
        additionalProperties: false,
        required: ["approval_type", "content_version", "decision"],
        properties: {
          approval_type: { type: "string", enum: ["script", "final_video", "publication"] },
          content_version: { type: "string", minLength: 1, maxLength: 160 },
          decision: { type: "string", enum: ["approved", "rejected"] },
          destination: { type: "string", maxLength: 300 },
        },
      },
    },
  }, async (request, reply) => {
    if (!isApprovalType(request.body.approval_type)) {
      return reply.code(400).send({ error: "Unsupported approval type." });
    }
    if (request.body.approval_type === "publication" && !request.body.destination?.trim()) {
      return reply.code(400).send({ error: "Publication approval requires an explicit destination." });
    }

    try {
      const approval = await supabaseRequest<Record<string, unknown>>(
        config,
        token(request),
        "rpc/fvdc_submit_workflow_approval",
        {
          method: "POST",
          body: JSON.stringify({
            p_run_id: request.params.id,
            p_approval_type: request.body.approval_type,
            p_content_version: request.body.content_version,
            p_decision: request.body.decision,
            p_destination: request.body.destination ?? null,
          }),
        },
      );
      return reply.code(201).send({ data: approval });
    } catch {
      return reply.code(409).send({ error: "Approval could not be recorded for this workflow state." });
    }
  });
}
