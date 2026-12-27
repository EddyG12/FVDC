import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface VideoScene { heading: string; imageBytes: Uint8Array; }
export interface RenderedVideo { bytes: Uint8Array; durationSeconds: number; fileName: string; }

function timestamp(seconds: number): string {
  const value = Math.max(0, seconds);
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const whole = Math.floor(value % 60);
  const millis = Math.floor((value - Math.floor(value)) * 1000);
  return `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${whole.toString().padStart(2, "0")},${millis.toString().padStart(3, "0")}`;
}

function escapeSubtitle(value: string): string {
  return value.replace(/[\\{}]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
}

function runFfmpeg(args: string[], signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error("video_render_aborted"));
    const child = spawn(process.env.FVDC_FFMPEG_PATH || "ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => { stderr = (stderr + chunk).slice(-4000); });
    const abort = () => child.kill("SIGTERM");
    signal.addEventListener("abort", abort, { once: true });
    child.once("error", () => { signal.removeEventListener("abort", abort); reject(new Error("ffmpeg_unavailable")); });
    child.once("close", (code) => {
      signal.removeEventListener("abort", abort);
      if (signal.aborted) reject(new Error("video_render_aborted"));
      else if (code !== 0) reject(new Error(`ffmpeg_failed_${code ?? "unknown"}_${stderr.includes("No such file") ? "missing_input" : "render"}`));
      else resolve();
    });
  });
}

export async function renderVideo(
  audio: Uint8Array,
  scenes: VideoScene[],
  durationSeconds: number,
  signal: AbortSignal,
): Promise<RenderedVideo> {
  if (audio.length < 44 || audio.length > 8 * 1024 * 1024
    || Buffer.from(audio).toString("ascii", 0, 4) !== "RIFF"
    || Buffer.from(audio).toString("ascii", 8, 12) !== "WAVE"
    || !Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 900
    || scenes.length < 1 || scenes.length > 8) throw new Error("video_input_invalid");
  const directory = await mkdtemp(join(tmpdir(), "fvdc-render-"));
  try {
    const audioPath = join(directory, "voice.wav");
    const subtitlePath = join(directory, "captions.srt");
    const outputPath = join(directory, "final.mp4");
    await writeFile(audioPath, audio);
    const segment = durationSeconds / scenes.length;
    const captions = scenes.map((scene, index) =>
      `${index + 1}\n${timestamp(index * segment)} --> ${timestamp((index + 1) * segment)}\n${escapeSubtitle(scene.heading)}\n`
    ).join("\n");
    await writeFile(subtitlePath, captions, "utf8");
    const args: string[] = ["-hide_banner", "-loglevel", "error", "-y"];
    for (let i = 0; i < scenes.length; i += 1) {
      const imagePath = join(directory, `scene-${i + 1}.png`);
      await writeFile(imagePath, scenes[i]!.imageBytes);
      args.push("-loop", "1", "-t", segment.toFixed(3), "-i", imagePath);
    }
    args.push("-i", audioPath);
    const filters = scenes.map((_, index) =>
      `[${index}:v]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,setsar=1,fps=30,format=yuv420p[v${index}]`
    );
    filters.push(`${scenes.map((_, index) => `[v${index}]`).join("")}concat=n=${scenes.length}:v=1:a=0,subtitles='${subtitlePath.replace(/'/g, "\\'")}'[vout]`);
    args.push("-filter_complex", filters.join(";"), "-map", "[vout]", "-map", `${scenes.length}:a:0`,
      "-t", durationSeconds.toFixed(3), "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
      "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-pix_fmt", "yuv420p", outputPath);
    await runFfmpeg(args, signal);
    const bytes = await readFile(outputPath);
    if (bytes.length < 1024 || bytes.length > 100 * 1024 * 1024
      || bytes.toString("ascii", 4, 8) !== "ftyp") throw new Error("rendered_video_invalid");
    return { bytes, durationSeconds, fileName: "fvdc-video-final.mp4" };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
