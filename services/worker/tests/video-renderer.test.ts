import assert from "node:assert/strict";
import test from "node:test";
import { renderVideo } from "../src/video-renderer.js";

const validWave = Buffer.from([
  "RIFF", "0000", "WAVE", "fmt ", "1000", "0100", "0100", "44ac0000", "88580100", "0200", "1000", "data", "0000",
].join(""), "hex");

test("video renderer rejects invalid audio before invoking ffmpeg", async () => {
  await assert.rejects(renderVideo(new Uint8Array(10), [], 0, new AbortController().signal), /video_input_invalid/);
});

test("video renderer rejects an excessive scene count", async () => {
  const audio = Buffer.alloc(64);
  audio.write("RIFF", 0); audio.write("WAVE", 8);
  await assert.rejects(renderVideo(audio, Array.from({ length: 9 }, () => ({
    heading: "scene", imageBytes: new Uint8Array(24),
  })), 30, new AbortController().signal), /video_input_invalid/);
});
