import assert from "node:assert/strict";
import test from "node:test";
import { createVisualsImageHandler } from "../src/visuals-handler.js";
import type { WorkerRepository } from "../src/repository.js";
import type { ClaimedTask, VisualOutputRecord } from "../src/types.js";

const script = {
  run_id: "22222222-2222-4222-8222-222222222222",
  content_version: "approved-script-v3",
  content: [
    "ESCENA 1: Una playa al amanecer",
    "Visual: Olas tranquilas y cielo dorado.",
    "Narración: El océano es nuestro hogar.",
    "ESCENA 2: Vida marina",
    "Visual: Tortugas y peces bajo el agua.",
  ].join("\n"),
};
const task: ClaimedTask = {
  task_id: "11111111-1111-4111-8111-111111111111",
  run_id: script.run_id,
  task_type: "visuals",
  position: 3,
  attempt_count: 1,
  max_attempts: 3,
  lease_token: "33333333-3333-4333-8333-333333333333",
  payload: {},
};
const png = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
  0, 0, 0, 1, 0, 0, 0, 1,
]);

function fixture(approved = true) {
  const outputs: VisualOutputRecord[] = [];
  const uploaded: string[] = [];
  let generated = 0;
  const repository = {
    getApprovedScript: async () => approved ? script : null,
    getVisualOutputs: async () => outputs,
    saveVisualOutput: async (_task: ClaimedTask, version: string, scene: number,
      heading: string, fileName: string, storagePath: string, fileSize: number) => {
      const record = {
        id: "visual-" + scene,
        task_id: task.task_id,
        run_id: task.run_id,
        owner_id: "owner-1",
        source_script_version: version,
        scene_number: scene,
        heading,
        content_type: "image/png" as const,
        file_name: fileName,
        storage_path: storagePath,
        file_size_bytes: fileSize,
        created_at: new Date(0).toISOString(),
      };
      outputs.push(record);
      return { id: record.id };
    },
  } as unknown as WorkerRepository;
  const generator = {
    generate: async () => {
      generated += 1;
      return png;
    },
  };
  const storage = {
    upload: async (path: string) => { uploaded.push(path); },
    remove: async () => undefined,
  } as never;
  return {
    handler: createVisualsImageHandler(repository, generator, storage),
    outputs,
    uploaded,
    generated: () => generated,
  };
}

test("visual handler refuses to generate images without the latest approved script", async () => {
  const state = fixture(false);
  await assert.rejects(
    state.handler({ task, signal: new AbortController().signal }),
    /latest_script_version_not_approved/,
  );
  assert.equal(state.generated(), 0);
});

test("visual handler generates one private PNG per scene and persists its source version", async () => {
  const state = fixture();
  const result = await state.handler({ task, signal: new AbortController().signal });
  assert.equal(result?.imagesGenerated, true);
  assert.equal(result?.visualOutputCount, 2);
  assert.equal(state.generated(), 2);
  assert.equal(state.uploaded.length, 2);
  assert.deepEqual(state.outputs.map((item) => item.scene_number), [1, 2]);
  assert.ok(state.outputs.every((item) => item.source_script_version === script.content_version));
});

test("visual retries reuse outputs already saved for the same task and script version", async () => {
  const state = fixture();
  await state.handler({ task, signal: new AbortController().signal });
  const result = await state.handler({ task, signal: new AbortController().signal });
  assert.equal(result?.visualOutputCount, 2);
  assert.equal(state.generated(), 2);
  assert.equal(state.uploaded.length, 2);
});

test("visual generation rejects plans with more than eight scenes", async () => {
  const manyScenes = {
    ...script,
    content: Array.from({ length: 9 }, (_, index) => `ESCENA ${index + 1}: Escena ${index + 1}\nVisual: Plano ${index + 1}`).join("\n"),
  };
  const repository = {
    getApprovedScript: async () => manyScenes,
    getVisualOutputs: async () => [],
  } as unknown as WorkerRepository;
  const generator = { generate: async () => png };
  const storage = { upload: async () => undefined, remove: async () => undefined } as never;
  const handler = createVisualsImageHandler(repository, generator, storage);
  await assert.rejects(
    handler({ task, signal: new AbortController().signal }),
    /visual_scene_count_out_of_range/,
  );
});
