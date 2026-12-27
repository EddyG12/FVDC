import assert from "node:assert/strict";
import test from "node:test";
import { EspeakAudioSynthesizer } from "../src/audio-synthesizer.js";

test("eSpeak-NG creates a valid Spanish WAV file without a remote provider", async () => {
  const audio = await new EspeakAudioSynthesizer().synthesize(
    "Hola. Esta es una prueba de narración local para Fábrica Viral de Contenido.",
    "es",
    new AbortController().signal,
  );
  assert.equal(audio.contentType, "audio/wav");
  assert.equal(audio.fileName, "fvdc-narracion.wav");
  assert.ok(audio.bytes.length >= 44);
  assert.equal(audio.bytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(audio.bytes.toString("ascii", 8, 12), "WAVE");
  assert.ok(audio.durationSeconds > 0);
});

test("eSpeak-NG rejects oversized narration before loading the engine", async () => {
  await assert.rejects(
    new EspeakAudioSynthesizer().synthesize(
      "a".repeat(20_001),
      "es",
      new AbortController().signal,
    ),
    /invalid_narration_length/,
  );
});

test("eSpeak-NG respects an already-aborted task signal", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    new EspeakAudioSynthesizer().synthesize("Hola", "es", controller.signal),
    /audio_synthesis_aborted/,
  );
});
