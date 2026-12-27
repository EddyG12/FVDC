import type { ApprovedScriptRecord, TaskHandler } from "./types.js";
import type { WorkerRepository } from "./repository.js";

export interface ScenePlan {
  sceneNumber: number;
  heading: string;
  sourceText: string;
  visualPrompt: string;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function extractNarrationSegments(script: string): string[] {
  const labelled = [...script.matchAll(
    /(?:^|\n)\s*(?:narraci[oó]n|voz en off|locuci[oó]n)\s*:\s*([^\n]+)/gi,
  )]
    .map((match) => match[1]?.trim() ?? "")
    .filter(Boolean);

  if (labelled.length > 0) return labelled;

  const cleaned = script
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*(?:escena|scene)\s+\d+\s*[:—-]?\s*/gim, "")
    .trim();
  return cleaned ? [cleaned] : [];
}

export function createNarrationPlan(script: ApprovedScriptRecord): Record<string, unknown> {
  const segments = extractNarrationSegments(script.content);
  if (segments.length === 0) throw new Error("approved_script_has_no_narration");

  const ssml = [
    "<speak>",
    ...segments.map((segment) => `  <p>${escapeXml(segment)}</p>`),
    "</speak>",
  ].join("\n");

  return {
    kind: "narration_plan",
    status: "prepared",
    audioGenerated: false,
    sourceScriptVersion: script.content_version,
    language: "es",
    segments: segments.map((text, index) => ({ index: index + 1, text })),
    ssml,
  };
}

export function createVisualScenePlan(script: ApprovedScriptRecord): Record<string, unknown> {
  const headings = [...script.content.matchAll(
    /(?:^|\n)\s*(?:#{1,3}\s*)?(?:escena|scene)\s+(\d+)\s*[:—-]\s*([^\n]*)/gim,
  )];

  const scenes: ScenePlan[] = headings.length === 0
    ? [{
      sceneNumber: 1,
      heading: "Escena principal",
      sourceText: script.content.trim(),
      visualPrompt: script.content.trim(),
    }]
    : headings.map((match, index) => {
      const start = (match.index ?? 0) + match[0].length;
      const end = headings[index + 1]?.index ?? script.content.length;
      const body = script.content.slice(start, end).trim();
      const heading = match[2]?.trim() || `Escena ${match[1]}`;
      const sourceText = [heading, body].filter(Boolean).join("\n").trim();
      const visualPrompt = sourceText
        .replace(/(?:^|\n)\s*(?:narraci[oó]n|voz en off|locuci[oó]n)\s*:[^\n]*/gi, "")
        .trim() || heading;
      return {
        sceneNumber: Number(match[1]),
        heading,
        sourceText,
        visualPrompt,
      };
    });

  return {
    kind: "visual_scene_plan",
    status: "prepared",
    imagesGenerated: false,
    sourceScriptVersion: script.content_version,
    scenes,
  };
}

async function getApprovedScript(
  repository: WorkerRepository,
  runId: string,
): Promise<ApprovedScriptRecord> {
  const script = await repository.getApprovedScript(runId);
  if (!script) throw new Error("latest_script_version_not_approved");
  if (script.run_id !== runId || !script.content.trim() || !script.content_version) {
    throw new Error("approved_script_record_invalid");
  }
  return script;
}

export function createVoicePlanHandler(repository: WorkerRepository): TaskHandler {
  return async ({ task }) => createNarrationPlan(await getApprovedScript(repository, task.run_id));
}

export function createVisualsPlanHandler(repository: WorkerRepository): TaskHandler {
  return async ({ task }) => createVisualScenePlan(await getApprovedScript(repository, task.run_id));
}
