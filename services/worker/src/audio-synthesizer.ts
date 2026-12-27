import ESpeakNg from "espeak-ng";

const MAX_NARRATION_CHARACTERS = 20_000;
const MAX_AUDIO_BYTES = 8 * 1024 * 1024;

export interface SynthesizedAudio {
  bytes: Buffer;
  contentType: "audio/wav";
  fileName: string;
  durationSeconds: number;
}

export interface AudioSynthesizer {
  synthesize(text: string, language: string, signal: AbortSignal): Promise<SynthesizedAudio>;
}

export class EspeakAudioSynthesizer implements AudioSynthesizer {
  async synthesize(text: string, language: string, signal: AbortSignal): Promise<SynthesizedAudio> {
    const normalized = text.trim();
    if (!normalized || normalized.length > MAX_NARRATION_CHARACTERS) {
      throw new Error("invalid_narration_length");
    }
    if (signal.aborted) throw new Error("audio_synthesis_aborted");

    const voice = language === "es" ? "es" : "en";
    const outputPath = "/fvdc-narration.wav";
    const engine = await ESpeakNg({
      arguments: ["-v", voice, "-s", "145", "-a", "160", "-w", outputPath, normalized],
    });
    if (signal.aborted) throw new Error("audio_synthesis_aborted");

    const bytes = Buffer.from(engine.FS.readFile(outputPath));
    if (bytes.length < 44 || bytes.length > MAX_AUDIO_BYTES
      || bytes.toString("ascii", 0, 4) !== "RIFF"
      || bytes.toString("ascii", 8, 12) !== "WAVE") {
      throw new Error("audio_synthesis_invalid_wav");
    }

    const sampleRate = bytes.readUInt32LE(24);
    const byteRate = bytes.readUInt32LE(28);
    const dataSize = bytes.readUInt32LE(40);
    const durationSeconds = byteRate > 0 ? dataSize / byteRate : 0;
    if (sampleRate < 8_000 || sampleRate > 96_000 || durationSeconds <= 0) {
      throw new Error("audio_synthesis_invalid_metadata");
    }

    return {
      bytes,
      contentType: "audio/wav",
      fileName: "fvdc-narracion.wav",
      durationSeconds: Math.ceil(durationSeconds),
    };
  }
}
