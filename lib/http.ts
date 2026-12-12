import { z } from "zod";
import { AppError, toPublicError } from "./errors";
import type { RunMeta } from "./extract";
import { MAX_JSON_BODY_BYTES } from "./schemas";

/** Reads and validates a JSON body, rejecting oversized or malformed input. */
export async function readJson<T>(
  req: Request,
  schema: z.ZodType<T>,
  maxBytes = MAX_JSON_BODY_BYTES
): Promise<T> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new AppError(413, "body_too_large", "Request body is too large.");
  }
  const text = await req.text();
  if (new TextEncoder().encode(text).length > maxBytes) {
    throw new AppError(413, "body_too_large", "Request body is too large.");
  }

  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new AppError(400, "invalid_json", "Request body must be valid JSON.");
  }

  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const tooBig = issue?.code === "too_big";
    throw new AppError(
      tooBig ? 413 : 400,
      tooBig ? "input_too_large" : "invalid_request",
      issue?.message ?? "Invalid request body."
    );
  }
  return parsed.data;
}

/** Response headers describing which prompt/model produced a result. */
export function runHeaders(meta: RunMeta): Record<string, string> {
  return {
    "x-llm-variant": meta.variant,
    "x-llm-structured-mode": meta.mode,
    "x-llm-fallback": String(meta.fallbackUsed),
  };
}

type Logger = Pick<Console, "info" | "error">;

/**
 * Runs a route body, logs one structured line per request, and turns errors
 * into `{ error, requestId }` JSON with a safe message. Upstream details stay
 * in server logs only. Transcripts and audio are never logged.
 */
export async function handleRoute(
  route: string,
  fn: (log: (fields: Record<string, unknown>) => void) => Promise<Response>,
  logger: Logger = console
): Promise<Response> {
  const requestId = crypto.randomUUID();
  const started = Date.now();
  const fields: Record<string, unknown> = {};
  const log = (more: Record<string, unknown>) => Object.assign(fields, more);

  try {
    const res = await fn(log);
    res.headers.set("x-request-id", requestId);
    logger.info(
      JSON.stringify({ route, requestId, status: res.status, ms: Date.now() - started, ...fields })
    );
    return res;
  } catch (e) {
    const err = toPublicError(e);
    const cause = err.cause ?? e;
    const level = err.status >= 500 ? "error" : "info";
    logger[level](
      JSON.stringify({
        route,
        requestId,
        status: err.status,
        code: err.code,
        ms: Date.now() - started,
        ...fields,
        ...(err.status >= 500
          ? {
              cause:
                cause instanceof Error
                  ? { name: cause.name, message: cause.message }
                  : String(cause),
            }
          : {}),
      })
    );
    return Response.json(
      { error: err.publicMessage, code: err.code, requestId },
      { status: err.status, headers: { ...err.headers, "x-request-id": requestId } }
    );
  }
}
