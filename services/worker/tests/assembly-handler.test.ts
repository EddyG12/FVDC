import assert from "node:assert/strict";
import test from "node:test";
import { createAssemblyHandler } from "../src/assembly-handler.js";
import type { WorkerRepository } from "../src/repository.js";
import type { ClaimedTask } from "../src/types.js";

const task: ClaimedTask = {
  task_id: "11111111-1111-4111-8111-111111111111",
  run_id: "22222222-2222-4222-8222-222222222222",
  task_type: "assembly",
  position: 4,
  attempt_count: 1,
  max_attempts: 3,
  lease_token: "33333333-3333-4333-8333-333333333333",
  payload: {},
};

function fixture(approved: boolean, version: string) {
  let storageCalls = 0;
  let persistenceCalls = 0;
  const repository = {
    getVideoOutput: async () => null,
    getApprovedScript: async () => approved ? {
      run_id: task.run_id,
      content_version: "approved-v4",
      content: "Script content",
    } : null,
    getAssemblyInputs: async () => ({
      voice: { source_script_version: version, duration_seconds: 10, audio_bytes: Buffer.alloc(64) },
      visuals: [{
        source_script_version: version,
        heading: "Scene one",
        storage_path: task.run_id + "/" + task.task_id + "/scene-1.png",
      }],
    }),
    saveVideoOutput: async () => {
      persistenceCalls += 1;
      return { id: "video-1", content_version: "a".repeat(64) };
    },
  } as unknown as WorkerRepository;
  const storage = {
    download: async () => { storageCalls += 1; return new Uint8Array(24); },
    upload: async () => { storageCalls += 1; },
    remove: async () => undefined,
  } as never;
  return { handler: createAssemblyHandler(repository, storage), storageCalls: () => storageCalls,
    persistenceCalls: () => persistenceCalls };
}

test("assembly refuses to proceed without an approved script", async () => {
  const state = fixture(false, "approved-v4");
  await assert.rejects(state.handler({ task, signal: new AbortController().signal }),
    /latest_script_version_not_approved/);
  assert.equal(state.storageCalls(), 0);
  assert.equal(state.persistenceCalls(), 0);
});

test("assembly refuses audio and images from an older script version", async () => {
  const state = fixture(true, "approved-v3");
  await assert.rejects(state.handler({ task, signal: new AbortController().signal }),
    /assembly_assets_do_not_match_approved_script/);
  assert.equal(state.storageCalls(), 0);
  assert.equal(state.persistenceCalls(), 0);
});


test("assembly retry reuses the already persisted exact MP4 output", async () => {
  const repository = {
    getApprovedScript: async () => ({
      run_id: task.run_id,
      content_version: "approved-v4",
      content: "Script content",
    }),
    getVideoOutput: async () => ({
      id: "persisted-video",
      source_script_version: "approved-v4",
      content_version: "b".repeat(64),
      duration_seconds: "10.000",
      file_size_bytes: 2048,
    }),
    getAssemblyInputs: async () => { throw new Error("must not render again"); },
  } as unknown as WorkerRepository;
  const storage = {
    download: async () => { throw new Error("must not download again"); },
    upload: async () => { throw new Error("must not upload again"); },
  } as never;
  const handler = createAssemblyHandler(repository, storage);
  const result = await handler({ task, signal: new AbortController().signal });
  assert.equal(result?.videoOutputId, "persisted-video");
  assert.equal(result?.contentVersion, "b".repeat(64));
  assert.equal(result?.reused, true);
});
