import type { WorkerConfig } from "./config.js";
import type { WorkerRepository } from "./repository.js";
import type { ClaimedTask, TaskHandlers, WorkerLogger } from "./types.js";

const MAX_RETRY_DELAY_SECONDS = 15 * 60;

export function retryDelaySeconds(attempt: number): number {
  return Math.min(30 * 2 ** Math.max(0, attempt - 1), MAX_RETRY_DELAY_SECONDS);
}

function errorCode(error: unknown): string {
  if (error instanceof Error) return error.name;
  return "UnknownTaskError";
}

export class WorkerRuntime {
  private stopping = false;
  private readonly active = new Set<Promise<void>>();
  private readonly controllers = new Set<AbortController>();

  constructor(
    private readonly repository: WorkerRepository,
    private readonly handlers: TaskHandlers,
    private readonly config: WorkerConfig,
    private readonly logger: WorkerLogger,
  ) {}

  stop(): void {
    this.stopping = true;
    for (const controller of this.controllers) controller.abort();
  }

  async run(): Promise<void> {
    if (!this.config.enabled) {
      this.logger.info("Worker disabled; no tasks will be claimed.");
      return;
    }
    if (this.handlers.size === 0) {
      this.logger.info("No task handlers registered; worker remains idle and will not claim work.");
      while (!this.stopping) await this.delay(this.config.pollIntervalMs);
      return;
    }

    while (!this.stopping) {
      try {
        const recovered = await this.repository.recoverExpired(50);
        if (recovered > 0) this.logger.info("Expired task leases recovered.", { count: recovered });
        await this.fillCapacity();
      } catch (error) {
        this.logger.error("Worker polling cycle failed.", { error: errorCode(error) });
      }
      await this.delay(this.config.pollIntervalMs);
    }

    await Promise.allSettled([...this.active]);
  }

  private async fillCapacity(): Promise<void> {
    while (!this.stopping && this.active.size < this.config.concurrency) {
      const task = await this.repository.claim(
        this.config.workerId,
        [...this.handlers.keys()],
        this.config.leaseSeconds,
      );
      if (!task) return;

      let execution: Promise<void>;
      execution = this.execute(task).finally(() => this.active.delete(execution));
      this.active.add(execution);
    }
  }

  private async execute(task: ClaimedTask): Promise<void> {
    const handler = this.handlers.get(task.task_type);
    if (!handler) return;

    const controller = new AbortController();
    this.controllers.add(controller);
    const heartbeat = this.startHeartbeat(task, controller);
    try {
      const result = await handler({ task, signal: controller.signal });
      if (controller.signal.aborted) throw new Error("Task lease lost.");
      const completed = await this.repository.complete(task, this.config.workerId, result ?? {});
      if (!completed) this.logger.error("Task completion rejected because its lease is no longer valid.", { taskId: task.task_id });
      else this.logger.info("Task completed.", { taskId: task.task_id, taskType: task.task_type });
    } catch (error) {
      controller.abort();
      const recorded = await this.repository.fail(
        task,
        this.config.workerId,
        errorCode(error),
        retryDelaySeconds(task.attempt_count),
      ).catch(() => false);
      this.logger.error("Task execution failed.", { taskId: task.task_id, recorded, error: errorCode(error) });
    } finally {
      clearInterval(heartbeat);
      this.controllers.delete(controller);
    }
  }

  private startHeartbeat(task: ClaimedTask, controller: AbortController): ReturnType<typeof setInterval> {
    const interval = Math.max(1_000, Math.floor(this.config.leaseSeconds * 1_000 / 3));
    return setInterval(() => {
      void this.repository.heartbeat(task, this.config.workerId, this.config.leaseSeconds)
        .then((renewed) => {
          if (!renewed) controller.abort();
        })
        .catch(() => controller.abort());
    }, interval);
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
