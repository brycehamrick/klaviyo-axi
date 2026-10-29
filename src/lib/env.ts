import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AxiError } from "axi-sdk-js";

export const DEFAULT_API_URL = "https://a.klaviyo.com";

/**
 * API revision this CLI is built against (from the Klaviyo OpenAPI spec's
 * info.version). Sent as the `revision` header on every request so behavior
 * stays pinned; KLAVIYO_API_REVISION overrides it for forward compatibility.
 */
export const DEFAULT_API_REVISION = "2026-10-15";

export interface KlaviyoConfig {
  /** Private API key sent as `Authorization: Klaviyo-API-Key <key>`. */
  apiKey?: string;
  /** Public API key (6-char site id) for /client endpoints. */
  publicKey?: string;
  /** HTTPS-only REST base URL. */
  apiUrl: string;
  /** Pinned API revision (YYYY-MM-DD). */
  revision: string;
}

/**
 * Validate a user-supplied API base URL. HTTPS only, no embedded credentials,
 * query, or fragment - no localhost exception, because Klaviyo's API is a
 * public hosted endpoint.
 */
export function validateApiUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new AxiError(
      `KLAVIYO_API_URL is not a valid URL: ${redact(raw)}`,
      "VALIDATION_ERROR",
      ["Set KLAVIYO_API_URL=https://a.klaviyo.com (default) or another https:// URL"],
    );
  }
  if (parsed.protocol !== "https:") {
    throw new AxiError(
      `KLAVIYO_API_URL must use HTTPS, got protocol ${parsed.protocol}`,
      "VALIDATION_ERROR",
      ["The Klaviyo API host is https://a.klaviyo.com"],
    );
  }
  if (parsed.username || parsed.password) {
    throw new AxiError(
      "KLAVIYO_API_URL must not contain embedded credentials",
      "VALIDATION_ERROR",
      ["Pass the API key via the KLAVIYO_API_KEY environment variable instead"],
    );
  }
  if (parsed.search || parsed.hash) {
    throw new AxiError(
      "KLAVIYO_API_URL must not contain query parameters or fragments",
      "VALIDATION_ERROR",
    );
  }
  return parsed.toString();
}

/** Redact anything that looks like a Klaviyo credential from error text. */
export function redact(text: string, secret?: string): string {
  let out = text.replace(/\bKlaviyo-API-Key\s+([A-Za-z0-9._~+/=-]{10,})/gi, "Klaviyo-API-Key ***");
  out = out.replace(/\bBearer\s+([A-Za-z0-9._~+/=-]{20,})\b/g, "Bearer ***");
  out = out.replace(/\b(secret|api[_-]?key|public[_-]?key)['"]?\s*[:=]\s*['"]?([A-Za-z0-9._~+/=-]{12,})/gi, "$1: ***");
  if (secret && secret.length >= 4) {
    out = out.split(secret).join("***");
  }
  return out;
}

/** Parse a minimal `.env` payload: KEY=VALUE lines, `#` comments, optional quotes. */
export function parseDotEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    // `export KEY=VALUE` lines are accepted too.
    const keyParts = key.split(/\s+/);
    const cleanKey = keyParts[keyParts.length - 1] ?? key;
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    out[cleanKey] = value;
  }
  return out;
}

export interface ConfigInput {
  env?: NodeJS.ProcessEnv;
  /** Working directory to look for a `.env` file in (default: cwd). */
  cwd?: string;
  /** Injectable file reader for tests. */
  readFile?: (path: string) => string | undefined;
}

function readEnvFile(input: ConfigInput): Record<string, string> {
  const readFile =
    input.readFile ??
    ((path: string) => {
      try {
        return readFileSync(path, "utf8");
      } catch {
        return undefined;
      }
    });
  const content = readFile(join(input.cwd ?? process.cwd(), ".env"));
  return content === undefined ? {} : parseDotEnv(content);
}

/**
 * Resolve config from the environment, falling back to a `./.env` file in the
 * working directory. Real environment variables always win. The key is only
 * ever read - never logged, rendered, or written anywhere.
 */
export function resolveConfig(input: ConfigInput = {}): KlaviyoConfig {
  const env = input.env ?? process.env;
  const file = readEnvFile(input);
  const lookup = (key: string): string | undefined => {
    const fromEnv = env[key]?.trim();
    if (fromEnv !== undefined && fromEnv.length > 0) return fromEnv;
    const fromFile = file[key]?.trim();
    if (fromFile !== undefined && fromFile.length > 0) return fromFile;
    return undefined;
  };

  const rawUrl = lookup("KLAVIYO_API_URL") ?? DEFAULT_API_URL;
  const apiUrl = validateApiUrl(rawUrl);
  const revision = lookup("KLAVIYO_API_REVISION") ?? DEFAULT_API_REVISION;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(revision)) {
    throw new AxiError(
      `KLAVIYO_API_REVISION must be a YYYY-MM-DD date, got: ${revision}`,
      "VALIDATION_ERROR",
      [`The default is ${DEFAULT_API_REVISION}`],
    );
  }
  const apiKey = lookup("KLAVIYO_API_KEY");
  if (apiKey === "") {
    throw new AxiError(
      "KLAVIYO_API_KEY is set but empty",
      "VALIDATION_ERROR",
      ["Export a real private API key from Klaviyo > Settings > API Keys"],
    );
  }
  const publicKey = lookup("KLAVIYO_PUBLIC_KEY");
  return { apiKey, publicKey, apiUrl, revision };
}
