import { createVisualScenePlan } from "./production-plans.js";
import type { WorkerRepository } from "./repository.js";
import type { ImageGenerator } from "./image-generator.js";
import type { SupabaseVisualStorage } from "./visual-storage.js";
import type { TaskHandler } from "./types.js";

const MAX_SCENES = 8;

export function createVisualsImageHandler(
  repository: WorkerRepository,
  generator: ImageGenerator,
  storage: SupabaseVisualStorage,
): TaskHandler {
  return async ({ task, signal }) => {
    const script = await repository.getApprovedScript(task.run_id);
    if (!script) throw new Error("latest_script_version_not_approved");
    if (script.run_id !== task.run_id || !script.content.trim() || !script.content_version) {
      throw new Error("approved_script_record_invalid");
    }

    const plan = createVisualScenePlan(script);
    const scenes = plan.scenes as Array<{
      sceneNumber: number;
      heading: string;
      visualPrompt: string;
    }>;
    if (scenes.length === 0 || scenes.length > MAX_SCENES) {
      throw new Error("visual_scene_count_out_of_range");
    }
    const sceneNumbers = scenes.map((scene) => scene.sceneNumber);
    if (sceneNumbers.some((number) => !Number.isSafeInteger(number) || number < 1 || number > MAX_SCENES)
      || new Set(sceneNumbers).size !== sceneNumbers.length) {
      throw new Error("visual_scene_numbers_invalid");
    }

    const existing = await repository.getVisualOutputs(task.task_id);
    const byScene = new Map(existing.map((output) => [output.scene_number, output]));
    const completed: string[] = [];

    for (const scene of scenes) {
      if (signal.aborted) throw new Error("visual_generation_aborted");
      const saved = byScene.get(scene.sceneNumber);
      if (saved) {
        if (saved.source_script_version !== script.content_version) {
          throw new Error("visual_output_script_version_mismatch");
        }
        completed.push(saved.id);
        continue;
      }

      const bytes = await generator.generate(scene.visualPrompt, signal);
      if (signal.aborted) throw new Error("visual_generation_aborted");
      const storagePath = `${task.run_id}/${task.task_id}/scene-${scene.sceneNumber}.png`;
      await storage.upload(storagePath, bytes, signal);
      try {
        const output = await repository.saveVisualOutput(
          task,
          script.content_version,
          scene.sceneNumber,
          scene.heading,
          `fvdc-escena-${scene.sceneNumber}.png`,
          storagePath,
          bytes.length,
        );
        completed.push(output.id);
      } catch (error) {
        await storage.remove(storagePath);
        throw error;
      }
    }

    return {
      kind: "visual_images",
      imagesGenerated: true,
      sourceScriptVersion: script.content_version,
      visualOutputCount: completed.length,
      visualOutputIds: completed,
    };
  };
}
