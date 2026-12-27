const OPENAI_IMAGES_URL = "https://api.openai.com/v1/images/generations";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export interface ImageGenerator {
  generate(prompt: string, signal: AbortSignal): Promise<Uint8Array>;
}

export class OpenAiImageGenerator implements ImageGenerator {
  constructor(
    private readonly apiKey: string,
    private readonly model = "gpt-image-1",
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async generate(prompt: string, signal: AbortSignal): Promise<Uint8Array> {
    const response = await this.fetcher(OPENAI_IMAGES_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: this.model,
        prompt: prompt.slice(0, 4_000),
        size: "1024x1024",
        quality: "low",
        output_format: "png",
        n: 1,
      }),
      signal,
      redirect: "error",
    });
    if (!response.ok) throw new Error("image_provider_request_failed");
    const payload = await response.json() as {
      data?: Array<{ b64_json?: unknown }>;
    };
    const encoded = payload.data?.[0]?.b64_json;
    if (typeof encoded !== "string" || !encoded) {
      throw new Error("image_provider_returned_no_image");
    }
    const bytes = Buffer.from(encoded, "base64");
    if (bytes.length < 24 || bytes.length > MAX_IMAGE_BYTES
      || bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
      throw new Error("generated_image_invalid");
    }
    return new Uint8Array(bytes);
  }
}
