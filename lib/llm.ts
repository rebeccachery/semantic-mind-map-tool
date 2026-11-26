import OpenAI from "openai";
import type {
  ChatCompletion,
  ChatCompletionCreateParamsNonStreaming,
} from "openai/resources/chat/completions";
import type {
  Transcription,
  TranscriptionCreateParamsNonStreaming,
} from "openai/resources/audio/transcriptions";

/**
 * Provider-agnostic LLM + speech-to-text configuration.
 *
 * Any OpenAI-compatible endpoint works (Groq, OpenRouter, Gemini's OpenAI
 * endpoint, Ollama, OpenAI) by changing env vars only. Defaults target Groq.
 */

export const DEFAULT_BASE_URL = "https://api.groq.com/openai/v1";
export const DEFAULT_LLM_MODEL = "openai/gpt-oss-120b";
export const DEFAULT_STT_MODEL = "whisper-large-v3";
export const DEFAULT_TIMEOUT_MS = 45_000;
export const DEFAULT_MAX_RETRIES = 2;

export type ReasoningEffort = "low" | "medium" | "high";

export type EndpointConfig = {
  baseURL: string;
  apiKey: string;
  model: string;
  /** Short provider name derived from the base URL, used in variant ids. */
  provider: string;
  timeoutMs: number;
  maxRetries: number;
};

export type LlmConfig = EndpointConfig & {
  reasoningEffort?: ReasoningEffort;
};

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

type Env = Record<string, string | undefined>;

function read(env: Env, key: string): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

function readInt(env: Env, key: string, fallback: number): number {
  const raw = read(env, key);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new ConfigError(`${key} must be a non-negative number, got "${raw}".`);
  }
  return Math.floor(n);
}

/** Maps a base URL to a short, stable provider name ("groq", "gemini", ...). */
export function providerName(baseURL: string): string {
  let host: string;
  try {
    host = new URL(baseURL).hostname;
  } catch {
    throw new ConfigError(`Invalid base URL: "${baseURL}".`);
  }
  if (host.endsWith("groq.com")) return "groq";
  if (host.endsWith("openai.com")) return "openai";
  if (host.endsWith("openrouter.ai")) return "openrouter";
  if (host.endsWith("googleapis.com")) return "gemini";
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
    return "local";
  }
  return host;
}

export function getLlmConfig(env: Env = process.env): LlmConfig {
  const apiKey = read(env, "LLM_API_KEY");
  if (!apiKey) {
    throw new ConfigError(
      "LLM_API_KEY is not set. Copy .env.example to .env.local and add your key."
    );
  }
  const baseURL = read(env, "LLM_BASE_URL") ?? DEFAULT_BASE_URL;
  const effort = read(env, "LLM_REASONING_EFFORT");
  if (effort && !["low", "medium", "high"].includes(effort)) {
    throw new ConfigError(
      `LLM_REASONING_EFFORT must be low, medium or high, got "${effort}".`
    );
  }
  return {
    baseURL,
    apiKey,
    model: read(env, "LLM_MODEL") ?? DEFAULT_LLM_MODEL,
    provider: providerName(baseURL),
    timeoutMs: readInt(env, "LLM_TIMEOUT_MS", DEFAULT_TIMEOUT_MS),
    maxRetries: readInt(env, "LLM_MAX_RETRIES", DEFAULT_MAX_RETRIES),
    reasoningEffort: effort as ReasoningEffort | undefined,
  };
}

/** Speech-to-text config. Each STT_* value falls back to its LLM_* value. */
export function getSttConfig(env: Env = process.env): EndpointConfig {
  const apiKey = read(env, "STT_API_KEY") ?? read(env, "LLM_API_KEY");
  if (!apiKey) {
    throw new ConfigError(
      "STT_API_KEY (or LLM_API_KEY) is not set. Copy .env.example to .env.local and add your key."
    );
  }
  const baseURL =
    read(env, "STT_BASE_URL") ?? read(env, "LLM_BASE_URL") ?? DEFAULT_BASE_URL;
  return {
    baseURL,
    apiKey,
    model: read(env, "STT_MODEL") ?? DEFAULT_STT_MODEL,
    provider: providerName(baseURL),
    timeoutMs: readInt(
      env,
      "STT_TIMEOUT_MS",
      readInt(env, "LLM_TIMEOUT_MS", DEFAULT_TIMEOUT_MS)
    ),
    maxRetries: readInt(
      env,
      "STT_MAX_RETRIES",
      readInt(env, "LLM_MAX_RETRIES", DEFAULT_MAX_RETRIES)
    ),
  };
}

const clients = new Map<string, OpenAI>();

/** Returns a cached client for an endpoint (one per base URL + key + limits). */
export function clientFor(config: EndpointConfig): OpenAI {
  const key = [
    config.baseURL,
    config.apiKey,
    config.timeoutMs,
    config.maxRetries,
  ].join("\0");
  let client = clients.get(key);
  if (!client) {
    client = new OpenAI({
      baseURL: config.baseURL,
      apiKey: config.apiKey,
      timeout: config.timeoutMs,
      maxRetries: config.maxRetries,
    });
    clients.set(key, client);
  }
  return client;
}

/**
 * The subset of the OpenAI client this app uses. Typing against it (rather
 * than the full class) lets tests and the eval harness pass a mock.
 */
export type ChatClient = {
  chat: {
    completions: {
      create(
        body: ChatCompletionCreateParamsNonStreaming
      ): PromiseLike<ChatCompletion>;
    };
  };
};

export type SttClient = {
  audio: {
    transcriptions: {
      create(
        body: TranscriptionCreateParamsNonStreaming<"json">
      ): PromiseLike<Transcription>;
    };
  };
};
