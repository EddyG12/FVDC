import assert from "node:assert/strict";
import test from "node:test";
import { createNarrationPlan, createVisualScenePlan, createVoicePlanHandler, createVisualsPlanHandler } from "../src/production-plans.js";
import type { WorkerRepository } from "../src/repository.js";
import type { ApprovedScriptRecord, ClaimedTask } from "../src/types.js";

const script: ApprovedScriptRecord = {
  run_id: "22222222-2222-4222-8222-222222222222",
  content_version: "script-approved-v2",
  content: [
    "# El océano necesita nuestra ayuda",
    "ESCENA 1: Una playa limpia al amanecer",
    "Narración: El océano es el hogar de miles de especies.",
    "Visual: Mostrar olas tranquilas y fauna marina.",
    "ESCENA 2: Residuos en la costa",
    "Voz en off: Cada residuo que dejamos puede llegar al mar.",
  ].join("\n"),
};

const task: ClaimedTask = {
  task_id: "11111111-1111-4111-8111-111111111111",
  run_id: script.run_id,
  task_type: "voice",
  position: 2,
  attempt_count: 1,
  max_attempts: 3,
  lease_token: "33333333-3333-4333-8333-333333333333",
  payload: {},
};

test("narration plan uses only labelled narration and escapes SSML", () => {
  const result = createNarrationPlan({
    ...script,
    content: "Narración: Cuidemos <el> océano & sus especies.\nVisual: Mostrar el mar.",
  });
  assert.equal(result.kind, "narration_plan");
  assert.equal(result.audioGenerated, false);
  assert.equal(result.sourceScriptVersion, script.content_version);
  assert.match(String(result.ssml), /&lt;el&gt; océano &amp; sus especies/);
  assert.doesNotMatch(String(result.ssml), /Visual:/);
});

test("visual plan creates one prompt per scene and preserves source version", () => {
  const result = createVisualScenePlan(script);
  assert.equal(result.kind, "visual_scene_plan");
  assert.equal(result.imagesGenerated, false);
  assert.equal(result.sourceScriptVersion, script.content_version);
  const scenes = result.scenes as Array<Record<string, unknown>>;
  assert.equal(scenes.length, 2);
  assert.equal(scenes[0]?.sceneNumber, 1);
  assert.match(String(scenes[0]?.visualPrompt), /playa limpia/);
  assert.doesNotMatch(String(scenes[0]?.visualPrompt), /Narración:/);
});

test("voice and visuals handlers refuse to proceed without an approved script", async () => {
  const repository = { getApprovedScript: async () => null } as unknown as WorkerRepository;
  const voice = createVoicePlanHandler(repository);
  const visuals = createVisualsPlanHandler(repository);
  await assert.rejects(voice({ task, signal: new AbortController().signal }), /latest_script_version_not_approved/);
  await assert.rejects(visuals({ task: { ...task, task_type: "visuals" }, signal: new AbortController().signal }), /latest_script_version_not_approved/);
});

test("voice and visuals handlers carry the approved source version into their outputs", async () => {
  const repository = { getApprovedScript: async () => script } as unknown as WorkerRepository;
  const voice = createVoicePlanHandler(repository);
  const visuals = createVisualsPlanHandler(repository);
  const voiceResult = await voice({ task, signal: new AbortController().signal });
  const visualsResult = await visuals({ task: { ...task, task_type: "visuals" }, signal: new AbortController().signal });
  assert.equal(voiceResult?.sourceScriptVersion, script.content_version);
  assert.equal(visualsResult?.sourceScriptVersion, script.content_version);
});
