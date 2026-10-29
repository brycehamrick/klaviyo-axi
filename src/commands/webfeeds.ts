import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  oneOf,
  parseFlags,
  requireConfirm,
  requirePositional,
  requireString,
  type FlagDefinition,
} from "../lib/args.js";
import { compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import {
  attributesOf,
  CURSOR_PAGINATION_HELP,
  filterEquals,
  listEnvelope,
  mergeFilters,
  paginationQuery,
  PAGINATION_FLAGS,
  resolvePagination,
  resourceRow,
  resourceRows,
} from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

/**
 * Web feeds: reusable RSS/JSON/XML content blocks that drag-and-drop emails
 * can loop over. Klaviyo caps /api/web-feeds at page[size] 20 (default 5).
 */

export const WEBFEEDS_HELP = `klaviyo-axi webfeeds - manage web feeds (live content blocks for emails)

subcommands (read):
  webfeeds list               browse feeds (name filters)
  webfeeds get <id>           one feed: url, content type, method

subcommands (write, require --confirm):
  webfeeds create --name <n> --url <u> [--method get|post] [--content-type json|xml]
  webfeeds update <id> [--name] [--url] [--method] [--content-type]
  webfeeds delete <id>

flags:
${CURSOR_PAGINATION_HELP}
  (page size default 5, max 20 on this endpoint)

examples:
  klaviyo-axi webfeeds list
  klaviyo-axi webfeeds create --name "Blog posts" --url https://example.com/feed.json --confirm`;

const WEBFEED_PAGE_MAX = 20;

const LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  "name-contains": { type: "string" },
  "name-exact": { type: "string" },
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" } };

const CREATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  url: { type: "string" },
  method: { type: "string" },
  "content-type": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const UPDATE_FLAGS: Record<string, FlagDefinition> = {
  ...CREATE_FLAGS,
};

const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

export async function webfeedsCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return webfeedsList(rest, ctx);
    case "get":
      return webfeedsGet(rest, ctx);
    case "create":
      return webfeedsCreate(rest, ctx);
    case "update":
      return webfeedsUpdate(rest, ctx);
    case "delete":
      return webfeedsDelete(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: WEBFEEDS_HELP };
    default:
      throw new AxiError(
        `unknown webfeeds subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi webfeeds --help` to see subcommands"],
      );
  }
}

function feedRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: row["id"],
    name: attrs["name"],
    content_type: attrs["content_type"],
    updated: attrs["updated"],
  });
}

async function webfeedsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi webfeeds list";
  const { values } = parseFlags(args, commandPath, LIST_FLAGS);
  const page = resolvePagination(values, { pageSize: 5, max: WEBFEED_PAGE_MAX });
  const nameContains = requireString(values, "name-contains", commandPath);
  const nameExact = requireString(values, "name-exact", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const built = mergeFilters(
    undefined,
    [
      nameExact !== undefined ? filterEquals("name", nameExact) : undefined,
      nameContains !== undefined ? `contains(name,"${nameContains.replace(/"/g, '\\"')}")` : undefined,
    ].find((part): part is string => part !== undefined),
  );

  const payload = await ctx.client.request("GET", "/api/web-feeds", {
    query: { ...paginationQuery(page), filter: built },
  });
  const rows = resourceRows(payload).map(feedRow);
  const out = listEnvelope("webfeeds", rows, payload, page, "0 web feeds", [
    "Run `klaviyo-axi webfeeds get <id>` for one feed",
  ]);
  return renderResult(out, json);
}

async function webfeedsGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi webfeeds get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/web-feeds/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no web feed found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi webfeeds list` to see feeds",
    ]);
  }
  const attrs = attributesOf(row);
  const out = compact({
    web_feed: compact({
      id: row["id"],
      name: attrs["name"],
      url: attrs["url"],
      request_method: attrs["request_method"],
      content_type: attrs["content_type"],
      created: attrs["created"],
      updated: attrs["updated"],
    }),
    help: [
      "Run `klaviyo-axi webfeeds update <id> --url ... --confirm` to repoint it",
      "Reference a feed inside a template with its feed tag",
    ],
  });
  return renderResult(out, json);
}

async function webfeedsCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi webfeeds create";
  const { values } = parseFlags(args, commandPath, CREATE_FLAGS);
  const name = requireString(values, "name", commandPath);
  const url = requireString(values, "url", commandPath);
  const method = oneOf(values, "method", ["get", "post"] as const) ?? "get";
  const contentType = oneOf(values, "content-type", ["json", "xml"] as const) ?? "json";
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (name === undefined || url === undefined) {
    throw new AxiError("webfeeds create requires --name and --url", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  requireConfirm(values, commandPath, `create web feed "${name}" pointing at ${url}`);

  const payload = await ctx.client.request("POST", "/api/web-feeds", {
    body: {
      data: {
        type: "web-feed",
        attributes: { name, url, request_method: method, content_type: contentType },
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    created: row?.["id"] ?? "ok",
    name,
    help: ["Run `klaviyo-axi webfeeds get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function webfeedsUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi webfeeds update";
  const { values, positionals } = parseFlags(args, commandPath, UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  const url = requireString(values, "url", commandPath);
  const method = oneOf(values, "method", ["get", "post"] as const);
  const contentType = oneOf(values, "content-type", ["json", "xml"] as const);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const attributes = compact({ name, url, request_method: method, content_type: contentType });
  if (Object.keys(attributes).length === 0) {
    throw new AxiError("webfeeds update requires at least one change flag", "VALIDATION_ERROR");
  }
  requireConfirm(values, commandPath, `update web feed ${id} (${Object.keys(attributes).join(", ")})`);

  await ctx.client.request("PATCH", `/api/web-feeds/${encodeURIComponent(id)}`, {
    body: { data: { type: "web-feed", id, attributes } },
  });
  const out = compact({
    updated: id,
    fields: Object.keys(attributes).join(", "),
    help: ["Run `klaviyo-axi webfeeds get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function webfeedsDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi webfeeds delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete web feed ${id}`);

  await ctx.client.request("DELETE", `/api/web-feeds/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi webfeeds list` to verify"],
  });
  return renderResult(out, json);
}
