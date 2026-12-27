import { createHash } from "node:crypto";
import type { WorkerRepository } from "./repository.js";
import type { SupabaseVideoStorage } from "./video-storage.js";
import { renderVideo } from "./video-renderer.js";
import type { TaskHandler } from "./types.js";

export function createAssemblyHandler(repository: WorkerRepository, storage: SupabaseVideoStorage): TaskHandler {
  return async ({ task, signal }) => {
    const script = await repository.getApprovedScript(task.run_id);
    if (!script) throw new Error("latest_script_version_not_approved");
    const existing = await repository.getVideoOutput(task.task_id);
    if (existing) {
      if (existing.source_script_version !== script.content_version) {
        throw new Error("video_output_script_version_mismatch");
      }
      return {
        kind: "final_video",
        videoOutputId: existing.id,
        sourceScriptVersion: existing.source_script_version,
        contentVersion: existing.content_version,
        durationSeconds: Number(existing.duration_seconds),
        fileSizeBytes: existing.file_size_bytes,
        contentType: "video/mp4",
        reused: true,
      };
    }
    const assets = await repository.getAssemblyInputs(task.run_id, script.content_version);
    if (!assets || assets.voice.source_script_version !== script.content_version
      || assets.visuals.length === 0
      || assets.visuals.some((item) => item.source_script_version !== script.content_version)) {
      throw new Error("assembly_assets_do_not_match_approved_script");
    }
    if (assets.visuals.length > 8) throw new Error("assembly_scene_count_out_of_range");
    const scenes = await Promise.all(assets.visuals.map(async (item) => ({
      heading: item.heading,
      imageBytes: await storage.download(item.storage_path, signal),
    })));
    const rendered = await renderVideo(assets.voice.audio_bytes, scenes, Number(assets.voice.duration_seconds), signal);
    if (signal.aborted) throw new Error("video_render_aborted");
    const storagePath = `${task.run_id}/${task.task_id}/final.mp4`;
    await storage.upload(storagePath, rendered.bytes, signal);
    try {
      const saved = await repository.saveVideoOutput(task, script.content_version, storagePath,
        rendered.fileName, rendered.bytes.length, rendered.durationSeconds,
        createHash("sha256").update(rendered.bytes).digest("hex"));
      return { kind: "final_video", videoOutputId: saved.id, sourceScriptVersion: script.content_version,
        contentVersion: saved.content_version, durationSeconds: rendered.durationSeconds,
        fileSizeBytes: rendered.bytes.length, contentType: "video/mp4" };
    } catch (error) {
      await storage.remove(storagePath);
      throw error;
    }
  };
}
