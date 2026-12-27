import assert from "node:assert/strict";
import test from "node:test";
import { generateScript } from "../src/providers.js";
import type { ProviderConfig } from "../src/providers.js";

const config: ProviderConfig = {
  primaryProvider: "openai",
  fallbackProvider: "gemini",
  openAiApiKey: "test-openai-key",
  geminiApiKey: "test-gemini-key",
  openAiModel: "gpt-6-luna",
  geminiModel: "gemini-3.8-flash",
  openAiInputCostPerMillionUsd: 0.4,
  openAiOutputCostPerMillionUsd: 1.6,
  geminiInputCostPerMillionUsd: 0.3,
  geminiOutputCostPerMillionUsd: 2.5,
};

test("uses OpenAI first and returns a versioned script with measured usage", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({
      output: [{ content: [{ type: "output_text", text: "A complete script with title, hook, scenes, narration, and a closing call to action." }] }],
      usage: { input_tokens: 100, output_tokens: 200 },
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const generated = await generateScript("Create a short educational video for students.", config, new AbortController().signal);
    assert.equal(calls, 1);
    assert.equal(generated.provider, "openai");
    assert.equal(generated.inputTokens, 100);
    assert.equal(generated.outputTokens, 200);
    assert.equal(generated.estimatedCostUsd, 0.00036);
    assert.equal(generated.contentVersion.length, 64);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("falls back to Gemini when OpenAI is unavailable", async () => {
  const originalFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    urls.push(String(input));
    if (urls.length === 1) return new Response("unavailable", { status: 503 });
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: "A complete fallback script with title, hook, scenes, narration, and closing." }] } }],
      usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 120, thoughtsTokenCount: 10 },
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const generated = await generateScript("Create a short educational video for students.", config, new AbortController().signal);
    assert.equal(urls.length, 2);
    assert.match(urls[0] ?? "", /api.openai.com/);
    assert.match(urls[1] ?? "", /generativelanguage.googleapis.com/);
    assert.equal(generated.provider, "gemini");
    assert.equal(generated.inputTokens, 80);
    assert.equal(generated.outputTokens, 130);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("does not call the fallback after cancellation", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  const controller = new AbortController();
  globalThis.fetch = async () => {
    calls += 1;
    controller.abort();
    throw new Error("aborted");
  };
  try {
    await assert.rejects(
      generateScript("Create a short educational video for students.", config, controller.signal),
      /provider_request_aborted/,
    );
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
