import type { Pool } from "pg";
import type { GeneratedScript } from "./providers.js";
import type { SynthesizedAudio } from "./audio-synthesizer.js";
import type { AiUsageInput, AiUsageResult, ApprovedScriptRecord, AssemblyInputs, AssemblyVoiceRecord, AssemblyVisualRecord, ClaimedTask, ScriptOutputRecord, VideoOutputRecord, VoiceOutputRecord, VisualOutputRecord } from "./types.js";

interface ClaimRow {
  task_id: string;
  run_id: string;
  task_type: string;
  task_position: number;
  attempt_count: number;
  max_attempts: number;
  lease_token: string;
  payload: Record<string, unknown>;
}

export class WorkerRepository {
  constructor(private readonly pool: Pool) {}

  async claim(workerId: string, supportedTypes: string[], leaseSeconds: number): Promise<ClaimedTask | null> {
    if (supportedTypes.length === 0) return null;
    const result = await this.pool.query<ClaimRow>(
      "select * from public.fvdc_worker_claim($1, $2::text[], $3)",
      [workerId, supportedTypes, leaseSeconds],
    );
    const row = result.rows[0];
    return row ? {
      task_id: row.task_id,
      run_id: row.run_id,
      task_type: row.task_type,
      position: row.task_position,
      attempt_count: row.attempt_count,
      max_attempts: row.max_attempts,
      lease_token: row.lease_token,
      payload: row.payload ?? {},
    } : null;
  }

  async getScriptOutput(taskId: string): Promise<ScriptOutputRecord | null> {
    const result = await this.pool.query<{ output: ScriptOutputRecord | null }>(
      "select public.fvdc_worker_get_script_output($1) as output",
      [taskId],
    );
    return result.rows[0]?.output ?? null;
  }

  async getApprovedScript(runId: string): Promise<ApprovedScriptRecord | null> {
    const result = await this.pool.query<{ script: ApprovedScriptRecord | null }>(
      "select public.fvdc_worker_get_approved_script($1) as script",
      [runId],
    );
    return result.rows[0]?.script ?? null;
  }

  async getVoiceOutput(taskId: string): Promise<VoiceOutputRecord | null> {
    const result = await this.pool.query<VoiceOutputRecord>(
      `select id, task_id, run_id, owner_id, source_script_version, content_type,
              file_name, duration_seconds, audio_bytes, created_at
       from public.workflow_voice_outputs where task_id = $1 limit 1`,
      [taskId],
    );
    return result.rows[0] ?? null;
  }

  async saveVoiceOutput(
    task: ClaimedTask,
    sourceScriptVersion: string,
    audio: SynthesizedAudio,
  ): Promise<Pick<VoiceOutputRecord, "id" | "source_script_version" | "content_type" | "file_name" | "duration_seconds">> {
    const result = await this.pool.query<{ voice: Pick<VoiceOutputRecord, "id" | "source_script_version" | "content_type" | "file_name" | "duration_seconds"> | null }>(
      "select public.fvdc_worker_save_voice_output($1, $2, $3, $4, $5, $6) as voice",
      [task.task_id, task.lease_token, sourceScriptVersion, audio.fileName, audio.durationSeconds, audio.bytes],
    );
    const saved = result.rows[0]?.voice;
    if (!saved) throw new Error("voice_output_persistence_failed");
    return saved;
  }

  async getVisualOutputs(taskId: string): Promise<VisualOutputRecord[]> {
    const result = await this.pool.query<VisualOutputRecord>(
      `select id, task_id, run_id, owner_id, source_script_version, scene_number,
              heading, content_type, file_name, storage_path, file_size_bytes, created_at
       from public.workflow_visual_outputs where task_id = $1 order by scene_number`,
      [taskId],
    );
    return result.rows;
  }

  async saveVisualOutput(
    task: ClaimedTask,
    sourceScriptVersion: string,
    sceneNumber: number,
    heading: string,
    fileName: string,
    storagePath: string,
    fileSizeBytes: number,
  ): Promise<{ id: string }> {
    const result = await this.pool.query<{ visual: { id: string } | null }>(
      "select public.fvdc_worker_save_visual_output($1, $2, $3, $4, $5, $6, $7, $8) as visual",
      [task.task_id, task.lease_token, sourceScriptVersion, sceneNumber, heading, fileName, storagePath, fileSizeBytes],
    );
    const saved = result.rows[0]?.visual;
    if (!saved?.id) throw new Error("visual_output_persistence_failed");
    return saved;
  }

  async getAssemblyInputs(runId: string, sourceScriptVersion: string): Promise<AssemblyInputs | null> {
    const voice = await this.pool.query<AssemblyVoiceRecord>(
      `select v.source_script_version, v.duration_seconds, v.audio_bytes
       from public.workflow_voice_outputs v
       join public.workflow_tasks t on t.id = v.task_id
       where v.run_id = $1 and v.source_script_version = $2 and t.task_type = 'voice'
       order by t.position desc limit 1`,
      [runId, sourceScriptVersion],
    );
    const visuals = await this.pool.query<AssemblyVisualRecord>(
      `select v.source_script_version, v.heading, v.storage_path
       from public.workflow_visual_outputs v
       join public.workflow_tasks t on t.id = v.task_id
       where v.run_id = $1 and v.source_script_version = $2 and t.task_type = 'visuals'
       order by v.scene_number`,
      [runId, sourceScriptVersion],
    );
    const audio = voice.rows[0];
    if (!audio || visuals.rows.length === 0) return null;
    return { voice: audio, visuals: visuals.rows };
  }

  async getVideoOutput(taskId: string): Promise<VideoOutputRecord | null> {
    const result = await this.pool.query<VideoOutputRecord>(
      `select id, task_id, run_id, owner_id, source_script_version, content_version,
              file_name, file_size_bytes, duration_seconds
       from public.workflow_video_outputs where task_id = $1 limit 1`,
      [taskId],
    );
    return result.rows[0] ?? null;
  }

  async saveVideoOutput(
    task: ClaimedTask,
    sourceScriptVersion: string,
    storagePath: string,
    fileName: string,
    fileSizeBytes: number,
    durationSeconds: number,
    contentHash: string,
  ): Promise<{ id: string; content_version: string }> {
    const result = await this.pool.query<{ video: { id: string; content_version: string } | null }>(
      "select public.fvdc_worker_save_video_output($1, $2, $3, $4, $5, $6, $7, $8) as video",
      [task.task_id, task.lease_token, sourceScriptVersion, storagePath, fileName, fileSizeBytes, durationSeconds, contentHash],
    );
    const saved = result.rows[0]?.video;
    if (!saved?.id || !saved.content_version) throw new Error("video_output_persistence_failed");
    return saved;
  }

  async saveScriptOutput(
    task: ClaimedTask,
    generated: GeneratedScript,
    alertThresholdsUsd: number[],
  ): Promise<ScriptOutputRecord> {
    const result = await this.pool.query<{ output: ScriptOutputRecord }>(
      "select public.fvdc_worker_save_script_output($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::numeric[]) as output",
      [
        task.task_id, task.lease_token, generated.content, generated.contentVersion,
        generated.provider, generated.model, generated.inputTokens, generated.outputTokens,
        generated.estimatedCostUsd, alertThresholdsUsd,
      ],
    );
    const output = result.rows[0]?.output;
    if (!output) throw new Error("Script output persistence returned no result.");
    return output;
  }

  async recordAiUsage(input: AiUsageInput, alertThresholdsUsd: number[]): Promise<AiUsageResult> {
    const result = await this.pool.query<{ usage: AiUsageResult }>(
      "select public.fvdc_worker_record_ai_usage($1, $2, $3, $4, $5, $6, $7, $8, $9::numeric[]) as usage",
      [input.taskId, input.requestKey, input.provider, input.model, input.operation,
        input.inputTokens, input.outputTokens, input.estimatedCostUsd, alertThresholdsUsd],
    );
    const usage = result.rows[0]?.usage;
    if (!usage) throw new Error("AI usage recording returned no result.");
    return usage;
  }

  async heartbeat(task: ClaimedTask, workerId: string, leaseSeconds: number): Promise<boolean> {
    const result = await this.pool.query<{ renewed: boolean }>(
      "select public.fvdc_worker_heartbeat($1, $2, $3, $4) as renewed",
      [task.task_id, workerId, task.lease_token, leaseSeconds],
    );
    return result.rows[0]?.renewed === true;
  }

  async complete(task: ClaimedTask, workerId: string, result: Record<string, unknown>): Promise<boolean> {
    const response = await this.pool.query<{ completed: boolean }>(
      "select public.fvdc_worker_complete($1, $2, $3, $4::jsonb) as completed",
      [task.task_id, workerId, task.lease_token, JSON.stringify(result)],
    );
    return response.rows[0]?.completed === true;
  }

  async fail(task: ClaimedTask, workerId: string, errorCode: string, retryDelaySeconds: number): Promise<boolean> {
    const response = await this.pool.query<{ recorded: boolean }>(
      "select public.fvdc_worker_fail($1, $2, $3, $4, $5) as recorded",
      [task.task_id, workerId, task.lease_token, errorCode.slice(0, 500), retryDelaySeconds],
    );
    return response.rows[0]?.recorded === true;
  }

  async recoverExpired(limit: number): Promise<number> {
    const response = await this.pool.query<{ recovered: number }>(
      "select public.fvdc_worker_recover_expired($1) as recovered",
      [limit],
    );
    return Number(response.rows[0]?.recovered ?? 0);
  }
}
