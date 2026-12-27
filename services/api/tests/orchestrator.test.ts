import assert from "node:assert/strict";
import test from "node:test";
import {
  assertRunTransition,
  canTransitionRun,
  isApprovalType,
  nextRetryDelayMs,
} from "../src/modules/orchestrator/state.js";

test("workflow run transitions allow only defined forward paths", () => {
  assert.equal(canTransitionRun("queued", "running"), true);
  assert.equal(canTransitionRun("running", "waiting_approval"), true);
  assert.equal(canTransitionRun("waiting_approval", "queued"), true);
  assert.equal(canTransitionRun("completed", "running"), false);
  assert.equal(canTransitionRun("cancelled", "queued"), false);
  assert.throws(() => assertRunTransition("completed", "running"), /Invalid workflow transition/);
});

test("retry backoff is bounded and rejects invalid attempts", () => {
  assert.equal(nextRetryDelayMs(1), 30_000);
  assert.equal(nextRetryDelayMs(2), 60_000);
  assert.equal(nextRetryDelayMs(5), 480_000);
  assert.throws(() => nextRetryDelayMs(0), /between 1 and 5/);
  assert.throws(() => nextRetryDelayMs(6), /between 1 and 5/);
});

test("only the three explicit human approval gates are accepted", () => {
  assert.equal(isApprovalType("script"), true);
  assert.equal(isApprovalType("final_video"), true);
  assert.equal(isApprovalType("publication"), true);
  assert.equal(isApprovalType("publish_now"), false);
});
