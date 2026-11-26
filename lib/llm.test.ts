import { describe, expect, it } from "vitest";
import {
  ConfigError,
  DEFAULT_BASE_URL,
  DEFAULT_LLM_MODEL,
  DEFAULT_STT_MODEL,
  getLlmConfig,
  getSttConfig,
  providerName,
} from "./llm";

describe("getLlmConfig", () => {
  it("defaults to Groq", () => {
    const config = getLlmConfig({ LLM_API_KEY: "k" });
    expect(config).toMatchObject({
      baseURL: DEFAULT_BASE_URL,
      apiKey: "k",
      model: DEFAULT_LLM_MODEL,
      provider: "groq",
    });
    expect(config.reasoningEffort).toBeUndefined();
  });

  it("reads overrides", () => {
    const config = getLlmConfig({
      LLM_API_KEY: "k",
      LLM_BASE_URL: "http://localhost:11434/v1",
      LLM_MODEL: "llama3.2",
      LLM_TIMEOUT_MS: "1000",
      LLM_MAX_RETRIES: "0",
      LLM_REASONING_EFFORT: "low",
    });
    expect(config).toMatchObject({
      provider: "local",
      model: "llama3.2",
      timeoutMs: 1000,
      maxRetries: 0,
      reasoningEffort: "low",
    });
  });

  it("fails clearly without a key or with bad values", () => {
    expect(() => getLlmConfig({})).toThrow(ConfigError);
    expect(() => getLlmConfig({ LLM_API_KEY: " " })).toThrow(/LLM_API_KEY/);
    expect(() => getLlmConfig({ LLM_API_KEY: "k", LLM_TIMEOUT_MS: "soon" })).toThrow(
      /LLM_TIMEOUT_MS/
    );
    expect(() => getLlmConfig({ LLM_API_KEY: "k", LLM_REASONING_EFFORT: "max" })).toThrow(
      /LLM_REASONING_EFFORT/
    );
    expect(() => getLlmConfig({ LLM_API_KEY: "k", LLM_BASE_URL: "not a url" })).toThrow(
      ConfigError
    );
  });
});

describe("getSttConfig", () => {
  it("falls back to the LLM endpoint and key", () => {
    const config = getSttConfig({
      LLM_API_KEY: "k",
      LLM_BASE_URL: "https://api.openai.com/v1",
    });
    expect(config).toMatchObject({
      apiKey: "k",
      baseURL: "https://api.openai.com/v1",
      provider: "openai",
      model: DEFAULT_STT_MODEL,
    });
  });

  it("prefers STT_* values", () => {
    const config = getSttConfig({
      LLM_API_KEY: "k",
      STT_API_KEY: "s",
      STT_BASE_URL: "https://api.groq.com/openai/v1",
      STT_MODEL: "whisper-large-v3-turbo",
    });
    expect(config).toMatchObject({ apiKey: "s", provider: "groq", model: "whisper-large-v3-turbo" });
  });

  it("requires some key", () => {
    expect(() => getSttConfig({})).toThrow(ConfigError);
  });
});

describe("providerName", () => {
  it.each([
    ["https://api.groq.com/openai/v1", "groq"],
    ["https://generativelanguage.googleapis.com/v1beta/openai/", "gemini"],
    ["https://openrouter.ai/api/v1", "openrouter"],
    ["http://127.0.0.1:11434/v1", "local"],
    ["https://llm.example.com/v1", "llm.example.com"],
  ])("%s → %s", (url, name) => {
    expect(providerName(url)).toBe(name);
  });
});
