export const RUN_STATUSES = [
  "queued",
  "running",
  "waiting_approval",
  "completed",
  "failed",
  "cancelled",
] as const;

export type WorkflowRunStatus = (typeof RUN_STATUSES)[number];

const RUN_TRANSITIONS: Record<WorkflowRunStatus, readonly WorkflowRunStatus[]> = {
  queued: ["running", "cancelled"],
  running: ["waiting_approval", "completed", "failed", "cancelled"],
  waiting_approval: ["queued", "failed", "cancelled"],
  completed: [],
  failed: [],
  cancelled: [],
};

export function canTransitionRun(
  current: WorkflowRunStatus,
  next: WorkflowRunStatus,
): boolean {
  return RUN_TRANSITIONS[current].includes(next);
}

export function assertRunTransition(
  current: WorkflowRunStatus,
  next: WorkflowRunStatus,
): void {
  if (!canTransitionRun(current, next)) {
    throw new Error(`Invalid workflow transition: ${current} -> ${next}.`);
  }
}

export function nextRetryDelayMs(attempt: number): number {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > 5) {
    throw new Error("Retry attempt must be an integer between 1 and 5.");
  }
  return Math.min(30_000 * 2 ** (attempt - 1), 5 * 60_000);
}

export const REQUIRED_APPROVALS = ["script", "final_video", "publication"] as const;
export type ApprovalType = (typeof REQUIRED_APPROVALS)[number];

export function isApprovalType(value: string): value is ApprovalType {
  return (REQUIRED_APPROVALS as readonly string[]).includes(value);
}
