import { AppError } from "./errors";
import { clientFor, getSttConfig, type EndpointConfig, type SttClient } from "./llm";

/** Groq's free-tier upload limit for speech-to-text. Override with STT_MAX_BYTES. */
export const DEFAULT_MAX_AUDIO_BYTES = 25 * 1024 * 1024;

const AUDIO_EXTENSIONS = /\.(flac|m4a|mp3|mp4|mpeg|mpga|oga|ogg|opus|wav|webm)$/i;

export function maxAudioBytes(env: Record<string, string | undefined> = process.env): number {
  const raw = Number(env.STT_MAX_BYTES);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_MAX_AUDIO_BYTES;
}

/** Rejects missing, empty, oversized or non-audio uploads with a 4xx AppError. */
export function validateAudio(audio: unknown, maxBytes = maxAudioBytes()): File {
  if (!(audio instanceof File)) {
    throw new AppError(400, "missing_audio", "Missing 'audio' file in form data.");
  }
  if (audio.size === 0) {
    throw new AppError(400, "empty_audio", "Audio file is empty.");
  }
  if (audio.size > maxBytes) {
    const mb = Math.floor(maxBytes / (1024 * 1024));
    throw new AppError(
      413,
      "audio_too_large",
      `Audio file is too large (max ${mb} MB). Try a shorter recording.`
    );
  }
  const type = audio.type.toLowerCase();
  // Containers like mp4/webm are sometimes labelled video/* by the browser.
  const looksLikeAudio =
    type.startsWith("audio/") ||
    type === "video/mp4" ||
    type === "video/webm" ||
    (type === "" || type === "application/octet-stream"
      ? AUDIO_EXTENSIONS.test(audio.name)
      : false);
  if (!looksLikeAudio) {
    throw new AppError(415, "unsupported_audio", "That file doesn't look like audio.");
  }
  return audio;
}

export async function transcribeAudio(
  audio: File,
  options: { client?: SttClient; config?: Pick<EndpointConfig, "model"> } = {}
): Promise<{ text: string; model: string }> {
  const env = options.client && options.config ? undefined : getSttConfig();
  const config = options.config ?? env!;
  const client = options.client ?? clientFor(env!);

  const transcription = await client.audio.transcriptions.create({
    file: audio,
    model: config.model,
    response_format: "json",
  });

  return { text: transcription.text, model: config.model };
}
