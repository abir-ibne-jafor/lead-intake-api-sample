import { ApiError, toErrorResponse } from "./errors.ts";
import { RateLimiter } from "./rateLimit.ts";
import { InMemoryLeadStore, type LeadStore } from "./store.ts";
import { parsePagination, validateLeadInput } from "./validation.ts";

/**
 * The application core, deliberately transport-free.
 *
 * `handleRequest` takes plain data and returns plain data, so tests cover
 * routing, validation, and rate limiting without opening a socket.
 * `server.ts` is the thin adapter to Node's HTTP server; the same core
 * could sit behind a serverless function unchanged.
 */

export interface ApiRequest {
  method: string;
  /** Path + query, e.g. "/leads?limit=10" */
  url: string;
  headers?: Record<string, string | undefined>;
  /** Raw request body text ("" when there is none). */
  body?: string;
  /** Caller identity for rate limiting — client IP at the edge. */
  clientKey?: string;
}

export interface ApiResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

export interface AppOptions {
  store?: LeadStore;
  /** Writes (POST /leads) allowed per client per minute. Default 10. */
  writeLimitPerMinute?: number;
  now?: () => number;
  logger?: (line: string) => void;
}

const MAX_BODY_BYTES = 16_384;

export function createApp(opts: AppOptions = {}): {
  handleRequest: (req: ApiRequest) => ApiResponse;
} {
  const store = opts.store ?? new InMemoryLeadStore();
  const limiter = new RateLimiter({
    limit: opts.writeLimitPerMinute ?? 10,
    windowMs: 60_000,
    ...(opts.now ? { now: opts.now } : {}),
  });
  const log = opts.logger ?? (() => {});

  function handleRequest(req: ApiRequest): ApiResponse {
    const requestId = crypto.randomUUID();
    const startedAt = Date.now();
    try {
      const response = route(req);
      log(`${req.method} ${req.url} -> ${response.status} (${Date.now() - startedAt}ms) [${requestId}]`);
      return withRequestId(response, requestId);
    } catch (err) {
      const { status, body } = toErrorResponse(err);
      if (status >= 500) log(`ERROR ${req.method} ${req.url} [${requestId}] ${String(err)}`);
      return withRequestId({ status, headers: {}, body }, requestId);
    }
  }

  function withRequestId(res: ApiResponse, requestId: string): ApiResponse {
    return { ...res, headers: { ...res.headers, "x-request-id": requestId } };
  }

  function route(req: ApiRequest): ApiResponse {
    const url = new URL(req.url, "http://localhost");
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (path === "/health") {
      if (req.method !== "GET") throw ApiError.methodNotAllowed(req.method, path);
      return ok({ status: "ok" });
    }

    if (path === "/leads") {
      if (req.method === "POST") return createLead(req);
      if (req.method === "GET") {
        const { limit, offset } = parsePagination(url.searchParams);
        const { items, total } = store.list({ limit, offset });
        return ok({ items, total, limit, offset });
      }
      throw ApiError.methodNotAllowed(req.method, path);
    }

    const leadMatch = /^\/leads\/([^/]+)$/.exec(path);
    if (leadMatch) {
      if (req.method !== "GET") throw ApiError.methodNotAllowed(req.method, path);
      const lead = store.getById(decodeURIComponent(leadMatch[1] ?? ""));
      if (lead === undefined) throw ApiError.notFound("Lead");
      return ok(lead);
    }

    throw ApiError.notFound("Route");
  }

  function createLead(req: ApiRequest): ApiResponse {
    // Rate limit before parsing: cheap rejection first.
    const decision = limiter.check(req.clientKey ?? "anonymous");
    const rateHeaders = {
      "x-ratelimit-limit": String(decision.limit),
      "x-ratelimit-remaining": String(decision.remaining),
    };
    if (!decision.allowed) {
      const err = ApiError.tooManyRequests(decision.retryAfterSeconds);
      const { body } = toErrorResponse(err);
      return {
        status: err.status,
        headers: { ...rateHeaders, "retry-after": String(decision.retryAfterSeconds) },
        body,
      };
    }

    const rawBody = req.body ?? "";
    if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) {
      throw new ApiError(413, "payload_too_large", `Body must be at most ${MAX_BODY_BYTES} bytes.`);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      throw ApiError.badRequest("Body must be valid JSON.");
    }

    const lead = store.create(validateLeadInput(parsed));
    return { status: 201, headers: rateHeaders, body: lead };
  }

  function ok(body: unknown): ApiResponse {
    return { status: 200, headers: {}, body };
  }

  return { handleRequest };
}
