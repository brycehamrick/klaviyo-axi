import type { KlaviyoClient, RecordedRequest } from "../src/api/client.js";
import type { CommandContext } from "../src/context.js";
import type { KlaviyoConfig } from "../src/lib/env.js";

export const TEST_CONFIG: KlaviyoConfig = {
  apiKey: "klaviyo-test-key",
  apiUrl: "https://a.klaviyo.test/",
  revision: "2026-10-15",
};

export interface Recorded {
  method: string;
  path: string;
  query: Record<string, string> | undefined;
  body: unknown;
}

/**
 * Build a CommandContext whose client records every request and replays a
 * queued payload (default: empty object). No network access, ever.
 */
export function contextFor(
  payloads: Array<Record<string, unknown> | null> = [{}],
): { ctx: CommandContext; calls: Recorded[] } {
  const calls: Recorded[] = [];
  let index = 0;
  const client: KlaviyoClient = {
    config: TEST_CONFIG,
    request: async (method, path, opts = {}) => {
      calls.push({
        method,
        path,
        query: opts.query as Record<string, string> | undefined,
        body: opts.body,
      });
      const payload = payloads[Math.min(index++, payloads.length - 1)];
      return payload === null ? null : payload;
    },
  };
  return { ctx: { config: client.config, client }, calls };
}

/** A context with no key set - commands must fail before reaching the client. */
export function unauthenticatedContext(): CommandContext {
  const config: KlaviyoConfig = {
    apiUrl: "https://a.klaviyo.test/",
    revision: "2026-10-15",
  };
  return {
    config,
    client: {
      config,
      request: async () => {
        throw new Error("unauthenticated context must not reach the network");
      },
    },
  };
}

export type { RecordedRequest };

/** Minimal Klaviyo JSON:API list envelope. */
export function pageOf(
  type: string,
  rows: Array<Record<string, unknown>>,
  opts: { nextCursor?: string } = {},
): Record<string, unknown> {
  const base = `https://a.klaviyo.test/api/${type}`;
  return {
    data: rows.map((row) => ({ type, id: row["id"] ?? "id1", attributes: row, ...row })),
    links: {
      self: base,
      next: opts.nextCursor
        ? `${base}?page%5Bcursor%5D=${encodeURIComponent(opts.nextCursor)}`
        : null,
      prev: null,
    },
  };
}

/** Minimal Klaviyo JSON:API single-resource envelope. */
export function oneOf(
  type: string,
  attributes: Record<string, unknown>,
  opts: { id?: string; relationships?: Record<string, unknown> } = {},
): Record<string, unknown> {
  return {
    data: {
      type,
      id: opts.id ?? "id1",
      attributes,
      ...(opts.relationships ? { relationships: opts.relationships } : {}),
    },
  };
}
