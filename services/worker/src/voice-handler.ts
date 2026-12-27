import type { AudioSynthesizer } from "./audio-synthesizer.js";
import type { WorkerRepository } from "./repository.js";
import type { TaskHandler } from "./types.js";

const MAX_NARRATION_CHARACTERS = 20_000;

function narrationText(script: string): string {
  const labelled = [...script.matchAll(
    /(?:^|\\n)\\s*(?:narraci[oó]n|voz en off|locuci[oó]n)\\s*:\\s*([^\\n]+)/gi,
  )]
    .map((match) => match[1]?.trim() ?? "")
    .filter(Boolean);
  const text = labelled.length > 0
    ? labelled.join("\\n")
    : script
      .replace(/^\\s*#{1,6}\\s+/gm, "")
      .replace(/^\\s*(?:escena|scene)\\s+\\d+\\s*[:—-]?\\s*/gim, "")
      .replace(/^\\s*(?:visual|indicaci[oó]n visual)\\s*:[^\\n]*/gim, "")
      .trim();
  if (!text || text.length > MAX_NARRATION_CHARACTERS) {
    throw new Error("approved_script_has_invalid_narration");
  }
  return text;
}

export function createVoiceAudioHandler(
  repository: WorkerRepository,
  synthesizer: AudioSynthesizer,
): TaskHandler {
  return async ({ task, signal }) => {
    const script = await repository.getApprovedScript(task.run_id);
    if (!script) throw new Error("latest_script_version_not_approved");
    if (script.run_id !== task.run_id || !script.content.trim() || !script.content_version) {
      throw new Error("approved_script_record_invalid");
    }

    const existing = await repository.getVoiceOutput(task.task_id);
    if (existing) {
      if (existing.source_script_version !== script.content_version) {
        throw new Error("voice_output_script_version_mismatch");
      }
      return {
        kind: "voice_audio",
        audioGenerated: true,
        voiceOutputId: existing.id,
        sourceScriptVersion: existing.source_script_version,
        contentType: existing.content_type,
        fileName: existing.file_name,
        durationSeconds: existing.duration_seconds,
      };
    }

    const audio = await synthesizer.synthesize(narrationText(script.content), "es", signal);
    if (signal.aborted) throw new Error("audio_synthesis_aborted");
    const saved = await repository.saveVoiceOutput(task, script.content_version, audio);
    return {
      kind: "voice_audio",
      audioGenerated: true,
      voiceOutputId: saved.id,
      sourceScriptVersion: saved.source_script_version,
      contentType: saved.content_type,
      fileName: saved.file_name,
      durationSeconds: saved.duration_seconds,
    };
  };
}
