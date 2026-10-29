import { AxiError } from "axi-sdk-js";
import { redact, type KlaviyoConfig } from "../lib/env.js";

/**
 * Minimal REST client for the Klaviyo JSON:API (https://a.klaviyo.com/api).
 *
 * Auth is `Authorization: Klaviyo-API-Key <key>` plus a pinned `revision`
 * header (API versioning). Responses are JSON:API: list payloads carry
 * `data[]` + `links.next` cursor; mutations return the created/updated
 * resource; deletes return 204; async jobs (sends, bulk imports, reports)
 * return 202 with a job resource. Errors are `{errors: [...]}`.
 */

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface RequestOptions {
  /** Query params; undefined and empty-string values are dropped. */
  query?: Record<string, string | number | boolean | undefined>;
  /** JSON request body for POST/PUT/PATCH. */
  body?: unknown;
  timeoutMs?: number;
}

export interface KlaviyoClient {
  /**
   * Perform one REST call and return the parsed JSON body. 204 responses and
   * empty bodies resolve to null. Structured errors throw AxiError.
   */
  request(method: string, path: string, opts?: RequestOptions): Promise<Record<string, unknown> | null>;
  config: KlaviyoConfig;
}

export interface KlaviyoClientDeps {
  fetchImpl?: FetchLike;
}

export interface RecordedRequest {
  method: string;
  path: string;
  query: Record<string, string> | undefined;
  body: unknown;
  headers: Record<string, string>;
}

const DEFAULT_TIMEOUT_MS = 60_000;

export function createKlaviyoClient(
  config: KlaviyoConfig,
  deps: KlaviyoClientDeps = {},
): KlaviyoClient {
  const fetchImpl: FetchLike = deps.fetchImpl ?? ((url, init) => fetch(url, init));

  async function request(
    method: string,
    path: string,
    opts: RequestOptions = {},
  ): Promise<Record<string, unknown> | null> {
    const cleanPath = path.startsWith("/") ? path.slice(1) : path;
    // Command code URL-encodes dynamic segments (ids, emails), so percent
    // escapes are expected; traversal is blocked separately.
    if (!/^[a-zA-Z0-9/_{}.%?&=\[\]-]*$/.test(cleanPath) || cleanPath.includes("..")) {
      throw new AxiError(`invalid API path: ${path}`, "VALIDATION_ERROR");
    }
    const base = config.apiUrl.endsWith("/") ? config.apiUrl : `${config.apiUrl}/`;
    const url = new URL(`${base}${cleanPath}`);
    for (const [key, value] of Object.entries(opts.query ?? {})) {
      if (value === undefined || value === "" || value === false) continue;
      url.searchParams.set(key, String(value));
    }

    const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers: Record<string, string> = {
      "content-type": "application/json",
      accept: "application/json",
      revision: config.revision,
      "user-agent": "klaviyo-axi (+https://github.com/brycehamrick/klaviyo-axi)",
    };
    if (config.apiKey) headers["authorization"] = `Klaviyo-API-Key ${config.apiKey}`;

    let response: Response;
    try {
      response = await fetchImpl(url.toString(), {
        method,
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timer);
      if (isAbort(error)) {
        throw new AxiError(
          `Klaviyo API request timed out after ${timeoutMs}ms (${method} ${path})`,
          "TIMEOUT",
          ["Retry, or narrow the request with filters"],
        );
      }
      throw new AxiError(
        `Network error reaching Klaviyo at ${config.apiUrl}: ${redact(String(error), config.apiKey)}`,
        "NETWORK_ERROR",
        ["Check your connection and KLAVIYO_API_URL"],
      );
    }
    clearTimeout(timer);

    const bodyText = await response.text().catch(() => "");
    if (!response.ok) {
      throw httpError(response.status, bodyText, method, path, config);
    }
    if (bodyText.trim().length === 0) return null;
    try {
      const parsed: unknown = JSON.parse(bodyText);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { items: parsed };
      }
      return parsed as Record<string, unknown>;
    } catch {
      throw new AxiError(
        `Klaviyo API returned an unparseable response (${method} ${path}): ${bodyText.slice(0, 200)}`,
        "API_ERROR",
      );
    }
  }

  return { request, config };
}

export function isAbort(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" || error.message.toLowerCase().includes("aborted"))
  );
}

interface KlaviyoErrorShape {
  code?: string;
  title?: string;
  detail?: string;
  source?: { parameter?: string; pointer?: string };
}

function parseErrorBody(bodyText: string): KlaviyoErrorShape[] {
  try {
    const parsed: unknown = JSON.parse(bodyText);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const shape = parsed as { errors?: unknown };
      if (Array.isArray(shape.errors)) {
        return shape.errors.filter(
          (item): item is KlaviyoErrorShape => typeof item === "object" && item !== null,
        );
      }
    }
  } catch {
    // HTML error pages (Cloudflare) land here.
  }
  return [];
}

function describeErrors(errors: KlaviyoErrorShape[]): string {
  return errors
    .map((error) => {
      const parts = [error.title, error.detail].filter((part): part is string => typeof part === "string");
      const code = typeof error.code === "string" ? ` [${error.code}]` : "";
      return parts.length > 0 ? `${parts.join(": ")}${code}` : "";
    })
    .filter((part) => part.length > 0)
    .join("; ");
}

function httpError(
  status: number,
  bodyText: string,
  method: string,
  path: string,
  config: KlaviyoConfig,
): AxiError {
  const errors = parseErrorBody(bodyText);
  const message = redact(describeErrors(errors) || bodyText.slice(0, 200), config.apiKey);
  const where = `${method} ${path}`;
  const firstCode = errors[0]?.code ?? "";

  if (status === 400 || status === 422) {
    if (firstCode === "invalid_filter" || firstCode === "invalid_field" || firstCode === "invalid_attribute" || firstCode === "invalid_relationship" || firstCode === "parameter_invalid") {
      return new AxiError(`Klaviyo rejected ${where}: ${message}`, "VALIDATION_ERROR", [
        "Check the command flags against `klaviyo-axi <command> --help`",
      ]);
    }
    if (firstCode === "not_found" || /could not be found/i.test(message)) {
      return new AxiError(`Klaviyo resource not found for ${where}: ${message}`, "NOT_FOUND", [
        "Check the id argument against `klaviyo-axi` list output",
      ]);
    }
    return new AxiError(`Klaviyo rejected ${where}: ${message}`, "API_ERROR");
  }
  if (status === 401 || status === 403) {
    return new AxiError(
      `Klaviyo rejected authentication (HTTP ${status}) for ${where}: ${message}`,
      "AUTH_REQUIRED",
      [
        "Check KLAVIYO_API_KEY (private key from Klaviyo > Settings > API Keys)",
        "If the key is valid, it may lack the scope this endpoint requires",
      ],
    );
  }
  if (status === 404) {
    return new AxiError(`Klaviyo resource not found (HTTP 404) for ${where}: ${message}`, "NOT_FOUND", [
      "Check the id argument against `klaviyo-axi` list output",
    ]);
  }
  if (status === 405) {
    return new AxiError(`Method not allowed (HTTP 405) for ${where}`, "VALIDATION_ERROR");
  }
  if (status === 409) {
    return new AxiError(`Conflict (HTTP 409) for ${where}: ${message}`, "API_ERROR", [
      "The resource may already exist or be in a conflicting state",
    ]);
  }
  if (status === 429) {
    return new AxiError(
      `Klaviyo rate limit hit (HTTP 429) for ${where}: ${message}`,
      "RATE_LIMITED",
      [
        "Klaviyo uses burst + steady windows; wait for the window to reset, then retry",
        "Lower --limit or narrow filters to make fewer calls",
      ],
    );
  }
  return new AxiError(
    `Klaviyo API HTTP ${status} for ${where}${message ? `: ${message}` : ""}`,
    "API_ERROR",
  );
}
