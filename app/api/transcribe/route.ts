import type { NextRequest } from "next/server";
import { AppError } from "@/lib/errors";
import { guardAiRequest } from "@/lib/guard";
import { handleRoute } from "@/lib/http";
import { formatMegabytes } from "@/lib/limits";
import { maxAudioBytes, transcribeAudio, validateAudio } from "@/lib/transcribe";

export const runtime = "nodejs";
export const maxDuration = 60;

/** POST multipart form with an `audio` file → { text }. */
export async function POST(req: NextRequest) {
  return handleRoute("transcribe", async (log) => {
    const who = await guardAiRequest(req);
    log({ session: who.sessionId?.slice(0, 8) });
    const limit = maxAudioBytes();
    const declared = Number(req.headers.get("content-length"));
    // Allow a little headroom for multipart boundaries and headers.
    if (Number.isFinite(declared) && declared > limit + 64 * 1024) {
      throw new AppError(
        413,
        "audio_too_large",
        `Audio file is too large (max ${formatMegabytes(limit)}). Try a shorter recording.`
      );
    }

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      throw new AppError(400, "invalid_form", "Expected multipart form data with an 'audio' file.");
    }
    const audio = validateAudio(formData.get("audio"), limit);
    log({ bytes: audio.size, type: audio.type || "unknown" });

    const { text, model } = await transcribeAudio(audio);
    log({ model, chars: text.length });

    return Response.json({ text });
  });
}
