import { describe, expect, it, vi } from "vitest";
import { AppError } from "./errors";
import type { SttClient } from "./llm";
import { maxAudioBytes, transcribeAudio, validateAudio } from "./transcribe";

function file(bytes: number, name: string, type: string) {
  return new File([new Uint8Array(bytes)], name, { type });
}

function code(fn: () => unknown) {
  try {
    fn();
    return "ok";
  } catch (e) {
    return e instanceof AppError ? `${e.status} ${e.code}` : String(e);
  }
}

describe("validateAudio", () => {
  it("accepts audio, browser container types and bare extensions", () => {
    expect(code(() => validateAudio(file(10, "memo.webm", "audio/webm")))).toBe("ok");
    expect(code(() => validateAudio(file(10, "memo.m4a", "audio/x-m4a")))).toBe("ok");
    expect(code(() => validateAudio(file(10, "memo.mp4", "video/mp4")))).toBe("ok");
    expect(code(() => validateAudio(file(10, "memo.mp3", "")))).toBe("ok");
  });

  it("rejects missing, empty, huge and non-audio uploads", () => {
    expect(code(() => validateAudio(null))).toBe("400 missing_audio");
    expect(code(() => validateAudio("text"))).toBe("400 missing_audio");
    expect(code(() => validateAudio(file(0, "a.webm", "audio/webm")))).toBe("400 empty_audio");
    expect(code(() => validateAudio(file(11, "a.webm", "audio/webm"), 10))).toBe(
      "413 audio_too_large"
    );
    expect(code(() => validateAudio(file(10, "notes.pdf", "application/pdf")))).toBe(
      "415 unsupported_audio"
    );
    expect(code(() => validateAudio(file(10, "notes.txt", "")))).toBe("415 unsupported_audio");
  });
});

describe("maxAudioBytes", () => {
  it("defaults to 4 MB (under Vercel's body limit) and honours STT_MAX_BYTES", () => {
    expect(maxAudioBytes({})).toBe(4 * 1024 * 1024);
    expect(maxAudioBytes({ STT_MAX_BYTES: "1000" })).toBe(1000);
    expect(maxAudioBytes({ STT_MAX_BYTES: "lots" })).toBe(4 * 1024 * 1024);
  });
});

describe("transcribeAudio", () => {
  it("calls the configured model", async () => {
    const create = vi.fn(async () => ({ text: "hello" }));
    const client: SttClient = { audio: { transcriptions: { create } } };
    const audio = file(10, "memo.webm", "audio/webm");

    await expect(
      transcribeAudio(audio, { client, config: { model: "whisper-large-v3" } })
    ).resolves.toEqual({ text: "hello", model: "whisper-large-v3" });
    expect(create).toHaveBeenCalledWith({
      file: audio,
      model: "whisper-large-v3",
      response_format: "json",
    });
  });
});
