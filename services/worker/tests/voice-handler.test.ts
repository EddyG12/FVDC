import assert from "node:assert/strict";
import test from "node:test";
import { createVoiceAudioHandler } from "../src/voice-handler.js";
import type { AudioSynthesizer, SynthesizedAudio } from "../src/audio-synthesizer.js";
import type { WorkerRepository } from "../src/repository.js";
import type { ClaimedTask } from "../src/types.js";

const task: ClaimedTask = {
  task_id: "11111111-1111-4111-8111-111111111111",
  run_id: "22222222-2222-4222-8222-222222222222",
  task_type: "voice",
  position: 2,
  attempt_count: 1,
  max_attempts: 3,
  lease_token: "33333333-3333-4333-8333-333333333333",
  payload: {},
};
const script = {
  run_id: task.run_id,
  content_version: "approved-v1",
  content: "ESCENA 1: Playa\nNarración: Cuidemos el océano.\nVisual: Mostrar olas.",
};
const audio: SynthesizedAudio = {
  bytes: Buffer.from("RIFF"),
  contentType: "audio/wav",
  fileName: "fvdc-narracion.wav",
  durationSeconds: 4,
};

test("voice handler synthesizes only the latest approved narration and persists it", async () => {
  let saved = false;
  let receivedText = "";
  const repository = {
    getApprovedScript: async () => script,
    getVoiceOutput: async () => null,
    saveVoiceOutput: async (_task: ClaimedTask, version: string, generated: SynthesizedAudio) => {
      saved = true;
      assert.equal(version, "approved-v1");
      assert.equal(generated, audio);
      return { id: "voice-1", source_script_version: version, content_type: "audio/wav", file_name: generated.fileName, duration_seconds: generated.durationSeconds };
    },
  } as unknown as WorkerRepository;
  const synthesizer: AudioSynthesizer = {
    synthesize: async (text) => { receivedText = text; return audio; },
  };
  const handler = createVoiceAudioHandler(repository, synthesizer);
  const result = await handler({ task, signal: new AbortController().signal });
  assert.equal(receivedText, "Cuidemos el océano.");
  assert.equal(saved, true);
  assert.equal(result?.audioGenerated, true);
  assert.equal(result?.sourceScriptVersion, "approved-v1");
});

test("voice handler refuses missing approval and does not synthesize", async () => {
  let synthesized = false;
  const repository = { getApprovedScript: async () => null } as unknown as WorkerRepository;
  const synthesizer: AudioSynthesizer = {
    synthesize: async () => { synthesized = true; return audio; },
  };
  const handler = createVoiceAudioHandler(repository, synthesizer);
  await assert.rejects(handler({ task, signal: new AbortController().signal }), /latest_script_version_not_approved/);
  assert.equal(synthesized, false);
});

test("voice handler reuses the persisted audio for a retry of the same task", async () => {
  let synthesized = false;
  const existing = {
    id: "voice-1",
    source_script_version: "approved-v1",
    content_type: "audio/wav",
    file_name: "fvdc-narracion.wav",
    duration_seconds: 4,
  };
  const repository = {
    getApprovedScript: async () => script,
    getVoiceOutput: async () => existing,
  } as unknown as WorkerRepository;
  const synthesizer: AudioSynthesizer = {
    synthesize: async () => { synthesized = true; return audio; },
  };
  const result = await createVoiceAudioHandler(repository, synthesizer)({
    task, signal: new AbortController().signal,
  });
  assert.equal(synthesized, false);
  assert.equal(result?.voiceOutputId, "voice-1");
  assert.equal(result?.audioGenerated, true);
});
