/**
 * One error type for every expected failure.
 *
 * Handlers throw `ApiError`; a single place turns it into the wire format,
 * so clients always see the same shape:
 *
 *   { "error": { "code": "validation_error", "message": "...", "details": [...] } }
 *
 * Unexpected errors never leak internals — they become a generic 500.
 */

export interface ErrorDetail {
  field: string;
  issue: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ErrorDetail[];

  constructor(status: number, code: string, message: string, details: ErrorDetail[] = []) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(message: string, details: ErrorDetail[] = []): ApiError {
    return new ApiError(400, "bad_request", message, details);
  }

  static validation(details: ErrorDetail[]): ApiError {
    return new ApiError(422, "validation_error", "Request body failed validation.", details);
  }

  static notFound(what: string): ApiError {
    return new ApiError(404, "not_found", `${what} was not found.`);
  }

  static methodNotAllowed(method: string, path: string): ApiError {
    return new ApiError(405, "method_not_allowed", `${method} is not supported on ${path}.`);
  }

  static tooManyRequests(retryAfterSeconds: number): ApiError {
    return new ApiError(
      429,
      "rate_limited",
      `Too many requests. Retry after ${retryAfterSeconds} second(s).`,
    );
  }
}

export interface ErrorBody {
  error: { code: string; message: string; details?: ErrorDetail[] };
}

/** Map any thrown value to a safe status + body. */
export function toErrorResponse(err: unknown): { status: number; body: ErrorBody } {
  if (err instanceof ApiError) {
    const error: ErrorBody["error"] = { code: err.code, message: err.message };
    if (err.details.length > 0) error.details = err.details;
    return { status: err.status, body: { error } };
  }
  // Unknown failure: log-worthy upstream, but the client gets no internals.
  return {
    status: 500,
    body: { error: { code: "internal_error", message: "Something went wrong." } },
  };
}
