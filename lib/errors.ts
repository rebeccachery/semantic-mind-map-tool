import { APIConnectionTimeoutError, APIError } from "openai";
import { ConfigError } from "./llm";

/**
 * An error that is safe to show to the browser. Anything else is reported as
 * a generic failure, with details kept in server logs.
 */
export class AppError extends Error {
  /** Extra response headers, e.g. Retry-After on 429s. */
  readonly headers: Record<string, string>;

  constructor(
    readonly status: number,
    readonly code: string,
    readonly publicMessage: string,
    options?: { cause?: unknown; headers?: Record<string, string> }
  ) {
    super(publicMessage, { cause: options?.cause });
    this.name = "AppError";
    this.headers = options?.headers ?? {};
  }
}

/** The model's reply could not be turned into valid output, even after repair. */
export class StructuredOutputError extends Error {
  constructor(
    message: string,
    readonly raw: string | undefined
  ) {
    super(message);
    this.name = "StructuredOutputError";
  }
}

/** Maps any thrown value to a status code and a message safe for clients. */
export function toPublicError(e: unknown): AppError {
  if (e instanceof AppError) return e;

  if (e instanceof ConfigError) {
    return new AppError(
      500,
      "server_misconfigured",
      "The server isn't configured for AI requests yet.",
      { cause: e }
    );
  }

  if (e instanceof StructuredOutputError) {
    return new AppError(
      502,
      "invalid_model_output",
      "The AI returned a map we couldn't read. Please try again.",
      { cause: e }
    );
  }

  if (e instanceof APIConnectionTimeoutError) {
    return new AppError(
      504,
      "upstream_timeout",
      "The AI provider took too long to respond. Please try again.",
      { cause: e }
    );
  }

  if (e instanceof APIError) {
    if (e.status === 429) {
      return new AppError(
        429,
        "upstream_rate_limited",
        "The AI provider is busy right now. Please wait a minute and try again.",
        { cause: e }
      );
    }
    if (e.status === 413) {
      return new AppError(
        413,
        "upstream_too_large",
        "That recording is too large for the AI provider.",
        { cause: e }
      );
    }
    return new AppError(
      502,
      "upstream_error",
      "The AI provider returned an error. Please try again.",
      { cause: e }
    );
  }

  return new AppError(500, "internal_error", "Something went wrong.", {
    cause: e,
  });
}
