import { createHash } from "node:crypto";

export type AiProviderName = "openai" | "gemini";

export interface ProviderConfig {
  primaryProvider: AiProviderName;
  fallbackProvider: AiProviderName;
  openAiApiKey: string;
  geminiApiKey: string;
  openAiModel: string;
  geminiModel: string;
  openAiInputCostPerMillionUsd: number;
  openAiOutputCostPerMillionUsd: number;
  geminiInputCostPerMillionUsd: number;
  geminiOutputCostPerMillionUsd: number;
}

export interface GeneratedScript {
  content: string;
  contentVersion: string;
  provider: AiProviderName;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export class ProviderRequestError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "ProviderRequestError";
  }
}

function cost(input: number, output: number, inputRate: number, outputRate: number): number {
  return Number(((input * inputRate + output * outputRate) / 1_000_000).toFixed(8));
}

function version(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

async function requestJson(url: string, init: RequestInit, signal: AbortSignal): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal });
  } catch {
    if (signal.aborted) throw new ProviderRequestError("provider_request_aborted");
    throw new ProviderRequestError("provider_network_error");
  }
  if (!response.ok) {
    if (response.status === 429) throw new ProviderRequestError("provider_rate_limited");
    if (response.status >= 500) throw new ProviderRequestError("provider_unavailable");
    throw new ProviderRequestError("provider_request_rejected");
  }
  try {
    return await response.json() as Record<string, unknown>;
  } catch {
    throw new ProviderRequestError("provider_invalid_response");
  }
}

function nonNegativeInteger(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

async function generateOpenAi(brief: string, config: ProviderConfig, signal: AbortSignal): Promise<GeneratedScript> {
  const data = await requestJson("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.openAiApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: config.openAiModel,
      instructions: "Eres un guionista profesional. Produce un guion original, claro y listo para revisión humana. Devuelve únicamente el guion, con título, gancho inicial, escenas, narración y cierre. No afirmes hechos no respaldados por el brief.",
      input: brief,
      max_output_tokens: 3000,
    }),
  }, signal);
  const output = Array.isArray(data.output) ? data.output as Array<Record<string, unknown>> : [];
  const parts = output.flatMap((item) => Array.isArray(item.content) ? item.content as Array<Record<string, unknown>> : []);
  const content = parts.map((part) => typeof part.text === "string" ? part.text : "").filter(Boolean).join("\n").trim();
  const usage = (data.usage && typeof data.usage === "object" ? data.usage : {}) as Record<string, unknown>;
  const inputTokens = nonNegativeInteger(usage.input_tokens);
  const outputTokens = nonNegativeInteger(usage.output_tokens);
  if (content.length < 50 || inputTokens + outputTokens === 0) throw new ProviderRequestError("provider_empty_generation");
  return {
    content, contentVersion: version(content), provider: "openai", model: config.openAiModel,
    inputTokens, outputTokens,
    estimatedCostUsd: cost(inputTokens, outputTokens, config.openAiInputCostPerMillionUsd, config.openAiOutputCostPerMillionUsd),
  };
}

async function generateGemini(brief: string, config: ProviderConfig, signal: AbortSignal): Promise<GeneratedScript> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.geminiModel)}:generateContent`;
  const data = await requestJson(url, {
    method: "POST",
    headers: { "x-goog-api-key": config.geminiApiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: "Eres un guionista profesional. Produce un guion original, claro y listo para revisión humana. Devuelve únicamente el guion, con título, gancho inicial, escenas, narración y cierre. No afirmes hechos no respaldados por el brief." }] },
      contents: [{ role: "user", parts: [{ text: brief }] }],
      generationConfig: { temperature: 0.7, maxOutputTokens: 3000 },
    }),
  }, signal);
  const candidates = Array.isArray(data.candidates) ? data.candidates as Array<Record<string, unknown>> : [];
  const first = candidates[0];
  const candidateContent = first?.content && typeof first.content === "object" ? first.content as Record<string, unknown> : {};
  const parts = Array.isArray(candidateContent.parts) ? candidateContent.parts as Array<Record<string, unknown>> : [];
  const content = parts.map((part) => typeof part.text === "string" ? part.text : "").filter(Boolean).join("\n").trim();
  const usage = (data.usageMetadata && typeof data.usageMetadata === "object" ? data.usageMetadata : {}) as Record<string, unknown>;
  const inputTokens = nonNegativeInteger(usage.promptTokenCount);
  const outputTokens = nonNegativeInteger(usage.candidatesTokenCount) + nonNegativeInteger(usage.thoughtsTokenCount);
  if (content.length < 50 || inputTokens + outputTokens === 0) throw new ProviderRequestError("provider_empty_generation");
  return {
    content, contentVersion: version(content), provider: "gemini", model: config.geminiModel,
    inputTokens, outputTokens,
    estimatedCostUsd: cost(inputTokens, outputTokens, config.geminiInputCostPerMillionUsd, config.geminiOutputCostPerMillionUsd),
  };
}

export async function generateScript(
  brief: string,
  config: ProviderConfig,
  signal: AbortSignal,
): Promise<GeneratedScript> {
  const generate = (provider: AiProviderName) => provider === "openai"
    ? generateOpenAi(brief, config, signal)
    : generateGemini(brief, config, signal);
  try {
    return await generate(config.primaryProvider);
  } catch (primaryError) {
    if (signal.aborted) throw primaryError;
    try {
      return await generate(config.fallbackProvider);
    } catch {
      throw new ProviderRequestError(primaryError instanceof ProviderRequestError ? primaryError.code : "script_generation_failed");
    }
  }
}
