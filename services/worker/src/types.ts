export interface ClaimedTask {
  task_id: string;
  run_id: string;
  task_type: string;
  position: number;
  attempt_count: number;
  max_attempts: number;
  lease_token: string;
  payload: Record<string, unknown>;
}

export interface AiUsageInput {
  taskId: string;
  requestKey: string;
  provider: "openai" | "gemini";
  model: string;
  operation: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export interface AiUsageResult {
  inserted: boolean;
  monthlyTotalUsd: number;
  alertsTriggeredUsd: number[];
}

export interface ApprovedScriptRecord {
  run_id: string;
  content: string;
  content_version: string;
}

export interface ScriptOutputRecord {
  id: string;
  task_id: string;
  run_id: string;
  owner_id: string;
  content: string;
  content_version: string;
  provider: "openai" | "gemini";
  model: string;
  input_tokens: number;
  output_tokens: number;
  estimated_cost_usd: string | number;
  created_at: string;
}

export interface VoiceOutputRecord {
  id: string;
  task_id: string;
  run_id: string;
  owner_id: string;
  source_script_version: string;
  content_type: "audio/wav";
  file_name: string;
  duration_seconds: number | string;
  audio_bytes: Buffer;
  created_at: string;
}

export interface VisualOutputRecord {
  id: string;
  task_id: string;
  run_id: string;
  owner_id: string;
  source_script_version: string;
  scene_number: number;
  heading: string;
  content_type: "image/png";
  file_name: string;
  storage_path: string;
  file_size_bytes: number;
  created_at: string;
}

export interface TaskContext {
  task: ClaimedTask;
  signal: AbortSignal;
}

export type TaskHandler = (context: TaskContext) => Promise<Record<string, unknown> | void>;
export type TaskHandlers = ReadonlyMap<string, TaskHandler>;

export interface WorkerLogger {
  info(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export interface AssemblyVoiceRecord {
  source_script_version: string;
  duration_seconds: number;
  audio_bytes: Buffer;
}
export interface AssemblyVisualRecord {
  source_script_version: string;
  heading: string;
  storage_path: string;
}
export interface AssemblyInputs {
  voice: AssemblyVoiceRecord;
  visuals: AssemblyVisualRecord[];
}

export interface VideoOutputRecord {
  id: string;
  task_id: string;
  run_id: string;
  owner_id: string;
  source_script_version: string;
  content_version: string;
  file_name: string;
  file_size_bytes: number;
  duration_seconds: number | string;
}
