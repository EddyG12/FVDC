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
