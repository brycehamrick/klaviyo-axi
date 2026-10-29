import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  parseFlags,
  requireConfirm,
  requirePositional,
  requireString,
  splitCsv,
  type FlagDefinition,
} from "../lib/args.js";
import { asBoolean, asRecord, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import { snippet } from "../lib/truncate.js";
import {
  attributesOf,
  CURSOR_PAGINATION_HELP,
  listEnvelope,
  paginationQuery,
  PAGINATION_FLAGS,
  QUERY_FLAGS,
  QUERY_FLAGS_HELP,
  relationshipIds,
  resolvePagination,
  resourceRow,
  resourceRows,
  type ResolvedPagination,
} from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

export const WEBHOOKS_HELP = `klaviyo-axi webhooks - manage webhooks (outbound event delivery)

subcommands (read):
  webhooks list                        webhooks: name, endpoint, enabled, topics
  webhooks get <id>                    one webhook with its topic subscriptions
  webhooks topics                      available webhook topics (ids like event:...)
  webhooks topic get <topic-id>        one topic, e.g. event:klaviyo.sent_sms

subcommands (write, require --confirm):
  webhooks create --name <n> --url <u> --secret <s> --topic <t>[,<t>...]
                                       create a webhook subscribed to topics
  webhooks update <id> [--name] [--description] [--url] [--enabled <true|false>]
                                       update webhook fields
  webhooks delete <id>                 delete the webhook (delivery stops)

common list flags:
${CURSOR_PAGINATION_HELP}
${QUERY_FLAGS_HELP}

security notes:
  - --secret (secret_key) signs webhook requests. NEVER log it, echo it, or
    commit it; pass it directly on the command line only when creating.
  - Klaviyo truncates endpoint_url in responses for security.

topic ids come from \`webhooks topics\`, e.g. event:klaviyo.sent_sms,
event:klaviyo.placed_order, list:xyz (list subscriptions).

examples:
  klaviyo-axi webhooks list
  klaviyo-axi webhooks topics
  klaviyo-axi webhooks create --name "SMS events" --url https://www.example.com/hook \\
      --secret <secret> --topic event:klaviyo.sent_sms --confirm
  klaviyo-axi webhooks update WH123 --enabled false --confirm`;

const LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" } };

const TOPIC_GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" } };

const CREATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  description: { type: "string" },
  url: { type: "string" },
  secret: { type: "string" },
  topic: { type: "string", multiple: true },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const UPDATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  description: { type: "string" },
  url: { type: "string" },
  enabled: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

/** Parse "true"/"false" flag text into a boolean (anything else fails loud). */
function flagBoolean(raw: string | undefined, flagName: string, commandPath: string): boolean | undefined {
  if (raw === undefined) return undefined;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new AxiError(`--${flagName} must be true or false, got: ${raw}`, "VALIDATION_ERROR", [
    `Run \`${commandPath} --help\` for usage`,
  ]);
}

export async function webhooksCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return webhooksList(rest, ctx);
    case "get":
      return webhooksGet(rest, ctx);
    case "topics":
      return webhooksTopics(rest, ctx);
    case "topic":
      return webhooksTopic(rest, ctx);
    case "create":
      return webhooksCreate(rest, ctx);
    case "update":
      return webhooksUpdate(rest, ctx);
    case "delete":
      return webhooksDelete(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: WEBHOOKS_HELP };
    default:
      throw new AxiError(
        `unknown webhooks subcommand: ${sub} (valid: list, get, topics, topic, create, update, delete)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi webhooks --help` to see subcommands"],
      );
  }
}

function webhookRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  const topics = relationshipIds(row, "webhook-topics");
  return compact({
    id: asString(row["id"]),
    name: snippet(asString(attrs["name"]), 32),
    endpoint: snippet(asString(attrs["endpoint_url"]), 44),
    enabled: asBoolean(attrs["enabled"]) === true ? "yes" : "no",
    topics: topics.length > 0 ? topics.join(",") : undefined,
  });
}

async function webhooksList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi webhooks list";
  const { values } = parseFlags(args, commandPath, LIST_FLAGS);
  const page = resolvePagination(values);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", "/api/webhooks", {
    query: { ...paginationQuery(page) },
  });
  const rows = resourceRows(payload).map(webhookRow);
  const out = listEnvelope("webhooks", rows, payload, page, "0 webhooks", [
    "Run `klaviyo-axi webhooks get <id>` for one webhook",
    "Run `klaviyo-axi webhooks topics` to see available topics",
    "Run `klaviyo-axi webhooks create --name ... --url ... --secret ... --topic ... --confirm` to add one",
  ]);
  return renderResult(out, json);
}

async function webhooksGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi webhooks get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/webhooks/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no webhook found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi webhooks list` to see webhooks",
    ]);
  }
  const attrs = attributesOf(row);
  const out = compact({
    webhook: compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      description: asString(attrs["description"]),
      endpoint_url: asString(attrs["endpoint_url"]),
      enabled: asBoolean(attrs["enabled"]),
      created: asString(attrs["created_at"]),
      updated: asString(attrs["updated_at"]),
    }),
    topics: relationshipIds(row, "webhook-topics"),
    help: [
      "Run `klaviyo-axi webhooks update <id> --enabled false --confirm` to pause it",
      "Run `klaviyo-axi webhooks delete <id> --confirm` to remove it",
    ],
  });
  return renderResult(out, json);
}

async function webhooksTopics(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi webhooks topics";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  forbidExtraPositionals(positionals, 0, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", "/api/webhook-topics");
  const rows = resourceRows(payload).map((row) => compact({ topic: asString(row["id"]) }));
  const page: ResolvedPagination = { pageSize: 100 };
  const out = listEnvelope("topics", rows, payload, page, "0 webhook topics available to this account", [
    "Subscribe with `klaviyo-axi webhooks create --topic <topic> ... --confirm`",
  ]);
  return renderResult(out, json);
}

async function webhooksTopic(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi webhooks topic get";
  const { values, positionals } = parseFlags(args, commandPath, TOPIC_GET_FLAGS);
  const sub = positionals[0];
  if (sub !== "get") {
    throw new AxiError(
      `unknown webhooks topic subcommand: ${sub ?? "(none)"} (valid: get)`,
      "VALIDATION_ERROR",
      ["Run `klaviyo-axi webhooks --help` to see subcommands"],
    );
  }
  const id = requirePositional(positionals, 1, "topic-id", commandPath);
  forbidExtraPositionals(positionals, 2, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/webhook-topics/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no webhook topic found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi webhooks topics` to see topic ids",
    ]);
  }
  const out = compact({
    topic: compact({ id: asString(row["id"]) }),
    help: [
      "Run `klaviyo-axi webhooks create --topic <topic-id> ... --confirm` to subscribe",
    ],
  });
  return renderResult(out, json);
}

async function webhooksCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi webhooks create";
  const { values } = parseFlags(args, commandPath, CREATE_FLAGS);
  const name = requireString(values, "name", commandPath);
  const url = requireString(values, "url", commandPath);
  const secret = requireString(values, "secret", commandPath);
  const description = requireString(values, "description", commandPath);
  const topics = splitCsv(values["topic"] as string | string[] | undefined);
  const json = values["json"] === true;
  if (name === undefined || url === undefined || secret === undefined) {
    throw new AxiError("webhooks create requires --name, --url, and --secret", "VALIDATION_ERROR", [
      "Klaviyo requires all three fields at create time",
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  if (topics.length === 0) {
    throw new AxiError("webhooks create requires --topic <topic-id>[,<topic-id>...]", "VALIDATION_ERROR", [
      "List topic ids with `klaviyo-axi webhooks topics`",
    ]);
  }
  requireApiKey(ctx, commandPath);
  requireConfirm(
    values,
    commandPath,
    `create webhook "${name}" -> ${url} subscribed to ${topics.join(", ")} (secret signs requests; do not log it)`,
  );

  const payload = await ctx.client.request("POST", "/api/webhooks", {
    body: {
      data: {
        type: "webhook",
        attributes: compact({ name, description, endpoint_url: url, secret_key: secret }),
        relationships: {
          "webhook-topics": {
            data: topics.map((topic) => ({ type: "webhook-topic", id: topic })),
          },
        },
      },
    },
  });
  const row = asRecord(payload?.["data"]);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    name,
    endpoint_url: asString(attributesOf(row)["endpoint_url"]),
    topics,
    help: [
      "Run `klaviyo-axi webhooks get <id>` to verify",
      "Klaviyo truncates endpoint_url in responses for security",
    ],
  });
  return renderResult(out, json);
}

async function webhooksUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi webhooks update";
  const { values, positionals } = parseFlags(args, commandPath, UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  const description = requireString(values, "description", commandPath);
  const url = requireString(values, "url", commandPath);
  const enabled = flagBoolean(values["enabled"] as string | undefined, "enabled", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const attributes = compact({ name, description, endpoint_url: url, enabled });
  if (Object.keys(attributes).length === 0) {
    throw new AxiError(
      "webhooks update requires at least one of --name, --description, --url, --enabled",
      "VALIDATION_ERROR",
      [`Run \`${commandPath} --help\` for usage`],
    );
  }
  requireConfirm(values, commandPath, `update webhook ${id} (${Object.keys(attributes).join(", ")})`);

  const payload = await ctx.client.request("PATCH", `/api/webhooks/${encodeURIComponent(id)}`, {
    body: { data: { type: "webhook", id, attributes } },
  });
  const row = asRecord(payload?.["data"]);
  const attrs = attributesOf(row);
  const out = compact({
    updated: asString(row?.["id"]) ?? id,
    enabled: asBoolean(attrs["enabled"]),
    help: ["Run `klaviyo-axi webhooks get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function webhooksDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi webhooks delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete webhook ${id} (event delivery stops immediately)`);

  await ctx.client.request("DELETE", `/api/webhooks/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi webhooks list` to verify"],
  });
  return renderResult(out, json);
}
