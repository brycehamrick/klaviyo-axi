import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  oneOf,
  parseFlags,
  parseJsonFlag,
  requirePositional,
  requireConfirm,
  splitCsv,
  type FlagDefinition,
} from "../lib/args.js";
import { requireApiKey } from "../lib/auth.js";
import type { CommandContext } from "../context.js";

export const API_HELP = `klaviyo-axi api - raw JSON:API escape hatch

usage:
  api get <path> [--query k=v,...]
  api post|patch|delete <path> [--body <json>]     (writes require --confirm)

<path> is relative to https://a.klaviyo.com and starts with /api/, e.g.
api/profiles? No - pass api/profiles. Use this when a command does not exist
yet; file an issue for common paths.

examples:
  klaviyo-axi api get api/accounts
  klaviyo-axi api get api/lists --query 'page[size]=5'
  klaviyo-axi api get api/profiles --query 'filter=equals(email,"a@example.com")'
  klaviyo-axi api post api/events --body '{"data":{"type":"event",...}}' --confirm`;

const GET_FLAGS: Record<string, FlagDefinition> = {
  query: { type: "string" },
  json: { type: "boolean" },
};

const WRITE_FLAGS: Record<string, FlagDefinition> = {
  body: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const METHODS = ["get", "post", "patch", "delete"] as const;

export async function apiCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const method = oneOf({ method: args[0] }, "method", METHODS);
  if (!method) {
    return { help_text: API_HELP };
  }
  const rest = args.slice(1);
  const commandPath = `klaviyo-axi api ${method}`;
  const flags = method === "get" ? GET_FLAGS : WRITE_FLAGS;
  const { values, positionals } = parseFlags(rest, commandPath, flags);
  const path = requirePositional(positionals, 0, "path", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  if (!/^\/?api\/[a-zA-Z0-9/_{}.%-]*\/?$/.test(path) || path.includes("..")) {
    throw new AxiError(
      `path must start with api/ and contain only letters, digits, /, -, _, . (got: ${path})`,
      "VALIDATION_ERROR",
      ["Example: api/profiles, api/lists/abc123/relationships/profiles"],
    );
  }
  const cleanPath = path.startsWith("/") ? path.slice(1) : path;

  let query: Record<string, string> | undefined;
  if (values["query"] !== undefined) {
    query = {};
    for (const pair of splitCsv(values["query"] as string)) {
      const eq = pair.indexOf("=");
      if (eq <= 0) {
        throw new AxiError(`--query entries must be key=value, got: ${pair}`, "VALIDATION_ERROR");
      }
      query[pair.slice(0, eq)] = pair.slice(eq + 1);
    }
  }

  let body: unknown;
  if (method === "post" || method === "patch") {
    body = parseJsonFlag(values, "body");
    if (body === undefined) {
      throw new AxiError(`api ${method} requires --body <json>`, "VALIDATION_ERROR");
    }
  }

  if (method !== "get") {
    requireConfirm(
      values,
      commandPath,
      `${method.toUpperCase()} /${cleanPath}${body !== undefined ? ` with ${JSON.stringify(body).slice(0, 160)}` : ""}`,
    );
  }

  const payload = await ctx.client.request(method.toUpperCase(), `/${cleanPath}`, { query, body });
  const out: Record<string, unknown> = {
    request: `${method.toUpperCase()} /${cleanPath}`,
    response: payload ?? { result: "empty response (204)" },
  };
  out["help"] = [
    "Endpoint reference: https://developers.klaviyo.com/en/reference/api_overview",
    "Prefer a dedicated command when one exists (`klaviyo-axi --help`)",
  ];
  return renderResult(out, json);
}
