/**
 * Limits shared by the browser and the server. Keep this file free of
 * server-only imports: client components import it.
 */

/**
 * Largest audio upload we accept. Vercel functions reject request bodies over
 * ~4.5 MB before our code runs, so stay under that with room for multipart
 * overhead. On other hosts, raise it with STT_MAX_BYTES (server) and
 * NEXT_PUBLIC_MAX_AUDIO_BYTES (browser); Groq's free tier allows 25 MB.
 */
export const DEFAULT_MAX_AUDIO_BYTES = 4 * 1024 * 1024;

/**
 * Recorder bitrate. Speech is clear at 32 kbps Opus, and it keeps ~16 minutes
 * under the default upload limit (the browser default is often 128 kbps,
 * which hits 4 MB in about 4 minutes).
 */
export const RECORDER_BITS_PER_SECOND = 32_000;

/** Recordings stop automatically at this length so they fit the upload limit. */
export const MAX_RECORDING_MS = 15 * 60 * 1000;

function positive(raw: string | undefined): number | undefined {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Upload limit as the browser sees it. */
export function clientMaxAudioBytes(): number {
  return positive(process.env.NEXT_PUBLIC_MAX_AUDIO_BYTES) ?? DEFAULT_MAX_AUDIO_BYTES;
}

export function formatMegabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10} MB`;
}
