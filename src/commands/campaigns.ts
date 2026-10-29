import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  oneOf,
  parseFlags,
  parseJsonObjectFlag,
  requireConfirm,
  requirePositional,
  requireString,
  splitCsv,
  type FlagDefinition,
  type FlagValues,
} from "../lib/args.js";
import { asRecord, asRecordArray, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import { truncateText } from "../lib/truncate.js";
import {
  andFilters,
  attributesOf,
  CURSOR_PAGINATION_HELP,
  filterAny,
  filterEquals,
  listEnvelope,
  mergeFilters,
  paginationQuery,
  PAGINATION_FLAGS,
  QUERY_FLAGS,
  QUERY_FLAGS_HELP,
  quoteFilterValue,
  relationshipIds,
  resolvePagination,
  resourceRow,
  resourceRows,
  toDateTime,
} from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

export const CAMPAIGNS_HELP = `klaviyo-axi campaigns - manage campaigns (messages, scheduling, sends)

subcommands (read):
  campaigns list                     browse campaigns (name/id/archived filters)
  campaigns get <id>                 one campaign: name, send settings, counts
  campaigns messages <id>            messages on a campaign (id, name, status)
  campaigns message get <id>         one message + variation content (truncated)
  campaigns tags <id>                tags on a campaign
  campaigns send-job <id>            status of a campaign send job
  campaigns estimate <id>            estimated recipient count for a campaign
  campaigns report <id>              campaign analytics values (read-only POST)

subcommands (write, require --confirm):
  campaigns clone <id> --name <n>                     clone a campaign
  campaigns update <id> [--name] [--archive true|false]
  campaigns delete <id>                               delete a campaign
  campaigns message clone <id> --audience-id <aid> [--name]
  campaigns message update <id> [--name] [--status] [--definition <json>]
  campaigns message delete <id>
  campaigns message schedule <id> --at <rfc3339>      queue the send (LOUD)
  campaigns estimate refresh <id>                     re-estimate recipients
  campaigns send <id>                                 SEND to the live audience
  campaigns cancel <id>                               cancel a sending campaign

report flags:
  --statistics <csv>              e.g. recipients, opens, open_rate, click_rate,
                                  conversions, revenue_per_recipient (required)
  --conversion-metric-id <id>     metric id for conversion statistics (required)
  --timeframe <key>               e.g. last_7_days, last_30_days (default)
  --start / --end                 custom timeframe (YYYY-MM-DD or RFC 3339)
  --group-by <csv>                e.g. campaign_id, send_channel, variation

common list flags:
${CURSOR_PAGINATION_HELP}
${QUERY_FLAGS_HELP}

examples:
  klaviyo-axi campaigns list --name-contains Sale --sort -created_at
  klaviyo-axi campaigns messages abc123
  klaviyo-axi campaigns message schedule m1 --at 2026-11-01T09:00:00Z --confirm
  klaviyo-axi campaigns send abc123 --confirm`;

const CAMPAIGN_LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  "name-contains": { type: "string" },
  ids: { type: "string" },
  archived: { type: "string" },
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" }, full: { type: "boolean" } };
const MESSAGES_FLAGS: Record<string, FlagDefinition> = { cursor: { type: "string" }, json: { type: "boolean" } };
const REPORT_FLAGS: Record<string, FlagDefinition> = {
  statistics: { type: "string" },
  "conversion-metric-id": { type: "string" },
  timeframe: { type: "string" },
  start: { type: "string" },
  end: { type: "string" },
  "group-by": { type: "string" },
  filter: { type: "string" },
  "page-cursor": { type: "string" },
  json: { type: "boolean" },
};
const CLONE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};
const UPDATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  archive: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};
const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };
const MESSAGE_CLONE_FLAGS: Record<string, FlagDefinition> = {
  "audience-id": { type: "string" },
  name: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};
const MESSAGE_UPDATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  status: { type: "string" },
  definition: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};
const SCHEDULE_FLAGS: Record<string, FlagDefinition> = {
  at: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};
const ESTIMATE_REFRESH_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };
const SEND_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };
const CANCEL_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

/** Campaign values report statistics (CampaignValuesRequestDTO). */
const CAMPAIGN_STATISTICS = [
  "average_order_value",
  "bounce_rate",
  "bounced",
  "bounced_or_failed",
  "bounced_or_failed_rate",
  "click_rate",
  "click_to_open_rate",
  "clicks",
  "clicks_unique",
  "conversion_rate",
  "conversion_uniques",
  "conversion_value",
  "conversions",
  "delivered",
  "delivery_rate",
  "failed",
  "failed_rate",
  "message_segment_count_sum",
  "open_rate",
  "opens",
  "opens_unique",
  "recipients",
  "revenue_per_recipient",
  "spam_complaint_rate",
  "spam_complaints",
  "text_message_credit_usage_amount",
  "text_message_roi",
  "text_message_spend",
  "unsubscribe_rate",
  "unsubscribe_uniques",
  "unsubscribes",
] as const;

/** Timeframe keys (Timeframe schema). */
const TIMEFRAME_KEYS = [
  "last_12_months",
  "last_30_days",
  "last_365_days",
  "last_3_months",
  "last_7_days",
  "last_90_days",
  "last_month",
  "last_week",
  "last_year",
  "this_month",
  "this_week",
  "this_year",
  "today",
  "yesterday",
] as const;

/** Campaign message statuses (MessageDefinition.status). */
const MESSAGE_STATUSES = ["cancelled", "draft", "scheduled", "sending", "sent"] as const;

export async function campaignsCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return campaignsList(rest, ctx);
    case "get":
      return campaignsGet(rest, ctx);
    case "messages":
      return campaignsMessages(rest, ctx);
    case "message":
      return campaignMessage(rest, ctx);
    case "tags":
      return campaignsTags(rest, ctx);
    case "send-job":
      return campaignsSendJob(rest, ctx);
    case "estimate":
      return rest[0] === "refresh" ? estimateRefresh(rest.slice(1), ctx) : campaignsEstimate(rest, ctx);
    case "report":
      return campaignsReport(rest, ctx);
    case "clone":
      return campaignsClone(rest, ctx);
    case "update":
      return campaignsUpdate(rest, ctx);
    case "delete":
      return campaignsDelete(rest, ctx);
    case "send":
      return campaignsSend(rest, ctx);
    case "cancel":
      return campaignsCancel(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: CAMPAIGNS_HELP };
    default:
      throw new AxiError(
        `unknown campaigns subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi campaigns --help` to see subcommands"],
      );
  }
}

/** Nested dispatch: campaigns message <get|clone|update|delete|schedule>. */
async function campaignMessage(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "get":
      return messageGet(rest, ctx);
    case "clone":
      return messageClone(rest, ctx);
    case "update":
      return messageUpdate(rest, ctx);
    case "delete":
      return messageDelete(rest, ctx);
    case "schedule":
      return messageSchedule(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      throw new AxiError(
        "campaigns message requires a subcommand: get, clone, update, delete, schedule",
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi campaigns --help` to see subcommands"],
      );
    default:
      throw new AxiError(
        `unknown campaigns message subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi campaigns --help` to see subcommands"],
      );
  }
}

/** Parse a true/false string flag into a boolean (loud failure otherwise). */
function boolFlag(values: FlagValues, name: string): boolean | undefined {
  const value = oneOf(values, name, ["true", "false"] as const);
  return value === undefined ? undefined : value === "true";
}

/** Required csv flag whose values must come from a fixed set. */
function requireEnumCsv(
  values: FlagValues,
  name: string,
  allowed: readonly string[],
  commandPath: string,
): string[] {
  const items = splitCsv(values[name] as string | undefined);
  if (items.length === 0) {
    throw new AxiError(`--${name} is required; allowed values: ${allowed.join(", ")}`, "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  for (const item of items) {
    if (!allowed.includes(item)) {
      throw new AxiError(`--${name}: unknown value "${item}"`, "VALIDATION_ERROR", [
        `Allowed values: ${allowed.join(", ")}`,
      ]);
    }
  }
  return items;
}

/** Report timeframe: a preset key (default last_30_days) or a start/end pair. */
function resolveReportTimeframe(values: FlagValues, commandPath: string): Record<string, unknown> {
  const key = oneOf(values, "timeframe", TIMEFRAME_KEYS);
  const start = requireString(values, "start", commandPath);
  const end = requireString(values, "end", commandPath);
  if (key !== undefined && (start !== undefined || end !== undefined)) {
    throw new AxiError("use either --timeframe <key> or --start/--end, not both", "VALIDATION_ERROR");
  }
  if (start !== undefined || end !== undefined) {
    if (start === undefined || end === undefined) {
      throw new AxiError("--start and --end must be used together", "VALIDATION_ERROR");
    }
    return { start: toDateTime(start, "start"), end: toDateTime(end, "end") };
  }
  return { key: key ?? "last_30_days" };
}

/** definitions live under attributes.definition.{...} in the omni-campaign model. */
function definitionOf(row: Record<string, unknown> | undefined): Record<string, unknown> {
  return asRecord(attributesOf(row)["definition"]) ?? {};
}

function campaignListRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  const definition = asRecord(attrs["definition"]);
  return compact({
    id: asString(row["id"]),
    name: asString(definition?.["name"]),
    archived: definition?.["archived"] === true ? true : undefined,
    created_at: asString(attrs["created_at"]),
  });
}

function messageListRow(row: Record<string, unknown>): Record<string, unknown> {
  const definition = definitionOf(row);
  const sendOptions = asRecord(definition["send_options"]);
  return compact({
    id: asString(row["id"]),
    name: asString(definition["name"]),
    status: asString(definition["status"]),
    send_time: asString(sendOptions?.["send_time"]),
  });
}

async function campaignsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns list";
  const { values } = parseFlags(args, commandPath, CAMPAIGN_LIST_FLAGS);
  const page = resolvePagination(values);
  const nameContains = requireString(values, "name-contains", commandPath);
  const ids = splitCsv(values["ids"] as string | undefined);
  const archived = boolFlag(values, "archived");
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  // Spec-supported filters only: name contains, id any, archived equals
  // (plus created_at/updated_at comparisons via raw --filter).
  const built = mergeFilters(
    rawFilter,
    andFilters([
      nameContains !== undefined ? `contains(name,${quoteFilterValue(nameContains)})` : undefined,
      filterAny("id", ids),
      archived !== undefined ? `equals(archived,${archived})` : undefined,
    ]),
  );

  const payload = await ctx.client.request("GET", "/api/campaigns", {
    query: {
      ...paginationQuery(page),
      filter: built,
      sort: requireString(values, "sort", commandPath),
      fields: requireString(values, "fields", commandPath),
      include: requireString(values, "include", commandPath),
    },
  });
  const rows = resourceRows(payload).map(campaignListRow);
  const out = listEnvelope("campaigns", rows, payload, page, "0 campaigns", [
    "Run `klaviyo-axi campaigns get <id>` for one campaign",
    "Run `klaviyo-axi campaigns messages <id>` to see its messages",
  ]);
  return renderResult(out, json);
}

async function campaignsGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  const full = values["full"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/campaigns/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no campaign found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi campaigns list` to see campaigns",
    ]);
  }
  const attrs = attributesOf(row);
  const definition = asRecord(attrs["definition"]);
  const description = asString(definition?.["description"]);
  const out = compact({
    campaign: compact({
      id: asString(row["id"]),
      name: asString(definition?.["name"]),
      archived: definition?.["archived"] === true ? true : undefined,
      builder: asString(definition?.["builder"]),
      description:
        description === undefined
          ? undefined
          : truncateText(description, full ? Number.MAX_SAFE_INTEGER : 200).value,
      send_settings: definition?.["send_settings"],
      created_at: asString(attrs["created_at"]),
      updated_at: asString(attrs["updated_at"]),
    }),
    message_ids: relationshipIds(row, "campaign-messages"),
    audience_ids: relationshipIds(row, "campaign-audiences"),
    tag_ids: relationshipIds(row, "tags"),
    help: [
      "Run `klaviyo-axi campaigns messages <id>` for message-level detail",
      "Run `klaviyo-axi campaigns estimate <id>` for the recipient estimate",
    ],
  });
  return renderResult(out, json);
}

async function campaignsMessages(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns messages";
  const { values, positionals } = parseFlags(args, commandPath, MESSAGES_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const cursor = typeof values["cursor"] === "string" ? (values["cursor"] as string) : undefined;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  // This endpoint pages with page[cursor] only (no page[size]).
  const payload = await ctx.client.request("GET", `/api/campaigns/${encodeURIComponent(id)}/campaign-messages`, {
    query: { "page[cursor]": cursor },
  });
  const rows = resourceRows(payload).map(messageListRow);
  const out = listEnvelope("messages", rows, payload, { pageSize: 100 }, "0 messages on this campaign", [
    "Run `klaviyo-axi campaigns message get <id>` for content and send options",
  ]);
  return renderResult(out, json);
}

async function messageGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns message get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  const full = values["full"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/campaign-messages/${encodeURIComponent(id)}`, {
    query: { include: "campaign-variations" },
  });
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no campaign message found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi campaigns messages <campaign-id>` to see messages",
    ]);
  }
  const definition = definitionOf(row);
  const limit = full ? Number.MAX_SAFE_INTEGER : 200;
  const variations = asRecordArray(payload?.["included"])
    .filter((included) => asString(included["type"]) === "campaign-variation")
    .map((included) => {
      const variationDefinition = definitionOf(included);
      const details = asRecord(variationDefinition["details"]);
      const body = asString(details?.["body"]);
      const subject = asString(details?.["subject"]);
      return compact({
        id: asString(included["id"]),
        name: asString(variationDefinition["name"]),
        channel: asString(details?.["channel"]),
        subject: subject === undefined ? undefined : truncateText(subject, limit).value,
        body: body === undefined ? undefined : truncateText(body, limit).value,
      });
    });
  const out = compact({
    message: compact({
      id: asString(row["id"]),
      name: asString(definition["name"]),
      status: asString(definition["status"]),
      send_options: definition["send_options"],
      tracking_options: definition["tracking_options"],
      created: asString(attributesOf(row)["created"]),
      updated: asString(attributesOf(row)["updated"]),
    }),
    variations,
    help: [
      "Long content is truncated — rerun with --full for complete text",
      "Run `klaviyo-axi campaigns message schedule <id> --at <rfc3339> --confirm` to schedule",
    ],
  });
  return renderResult(out, json);
}

async function campaignsTags(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns tags";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/campaigns/${encodeURIComponent(id)}/tags`);
  const rows = resourceRows(payload).map((row) =>
    compact({ id: asString(row["id"]), name: asString(attributesOf(row)["name"]) }),
  );
  const out = listEnvelope("tags", rows, payload, { pageSize: 100 }, "0 tags on this campaign");
  return renderResult(out, json);
}

async function campaignsSendJob(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns send-job";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/campaign-send-jobs/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  const out = compact({
    send_job: compact({
      id: asString(row?.["id"]),
      status: asString(attributesOf(row)["status"]),
    }),
    help: ["Run `klaviyo-axi campaigns cancel <id> --confirm` to stop a send in progress"],
  });
  return renderResult(out, json);
}

async function campaignsEstimate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns estimate";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/campaign-recipient-estimations/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  const out = compact({
    estimate: compact({
      id: asString(row?.["id"]),
      estimated_recipient_count: attributesOf(row)["estimated_recipient_count"],
    }),
    help: ["Run `klaviyo-axi campaigns estimate refresh <id> --confirm` to re-estimate"],
  });
  return renderResult(out, json);
}

/**
 * Read-only analytics query: POST /api/campaign-values-reports. Report queries
 * are POSTs but read-only, so no --confirm (AGENTS.md).
 */
async function campaignsReport(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns report";
  const { values, positionals } = parseFlags(args, commandPath, REPORT_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const statistics = requireEnumCsv(values, "statistics", CAMPAIGN_STATISTICS, commandPath);
  const conversionMetricId = requireString(values, "conversion-metric-id", commandPath);
  if (conversionMetricId === undefined) {
    throw new AxiError(
      "--conversion-metric-id is required (Klaviyo requires it for campaign values reports)",
      "VALIDATION_ERROR",
      ["Find metric ids with `klaviyo-axi metrics list`"],
    );
  }
  const timeframe = resolveReportTimeframe(values, commandPath);
  const groupBy = splitCsv(values["group-by"] as string | undefined);
  const rawFilter = requireString(values, "filter", commandPath);
  const pageCursor = requireString(values, "page-cursor", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const filter = mergeFilters(rawFilter, filterEquals("campaign_id", id));
  const payload = await ctx.client.request("POST", "/api/campaign-values-reports", {
    query: { page_cursor: pageCursor },
    body: {
      data: {
        type: "campaign-values-report",
        attributes: compact({
          statistics,
          timeframe,
          conversion_metric_id: conversionMetricId,
          group_by: groupBy.length > 0 ? groupBy : undefined,
          filter,
        }),
      },
    },
  });
  const row = resourceRow(payload);
  const rows = asRecordArray(attributesOf(row)["results"]);
  const next = reportNextCursor(payload);
  const out: Record<string, unknown> = { count: next !== undefined ? `${rows.length}+` : rows.length, results: rows };
  const help: string[] = [];
  if (rows.length === 0) {
    out["result"] = "0 campaign values rows";
  } else if (next !== undefined) {
    help.push(`next page: rerun with --page-cursor ${next}`);
  }
  help.push("Statistic values are point-in-time for the requested timeframe");
  out["help"] = help;
  return renderResult(out, json);
}

/** Extract the next page_cursor from a report response's links.next URL. */
function reportNextCursor(payload: Record<string, unknown> | null): string | undefined {
  const links = asRecord(payload?.["links"]);
  const next = asString(links?.["next"]);
  if (next === undefined) return undefined;
  try {
    const url = new URL(next);
    const cursor = url.searchParams.get("page_cursor");
    return cursor === null || cursor === "" ? undefined : cursor;
  } catch {
    return undefined;
  }
}

async function campaignsClone(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns clone";
  const { values, positionals } = parseFlags(args, commandPath, CLONE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  if (name === undefined) {
    throw new AxiError("campaigns clone requires --name", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `clone campaign ${id} as "${name}"`);

  const payload = await ctx.client.request("POST", "/api/campaign-clone", {
    body: { data: { type: "campaign", id, attributes: { name } } },
  });
  const row = resourceRow(payload);
  const out = compact({
    cloned: asString(row?.["id"]) ?? "ok",
    name: asString(asRecord(attributesOf(row)["definition"])?.["name"]) ?? name,
    source: id,
    help: ["Run `klaviyo-axi campaigns get <new-id>` to verify"],
  });
  return renderResult(out, json);
}

async function campaignsUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns update";
  const { values, positionals } = parseFlags(args, commandPath, UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  const archive = boolFlag(values, "archive");
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (name === undefined && archive === undefined) {
    throw new AxiError("campaigns update requires --name and/or --archive true|false", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  requireConfirm(
    values,
    commandPath,
    `update campaign ${id}${name !== undefined ? ` (name -> "${name}")` : ""}${archive !== undefined ? ` (archived -> ${archive})` : ""}`,
  );

  // Campaign updates patch attributes.definition.{name,archived} (spec body).
  const payload = await ctx.client.request("PATCH", `/api/campaigns/${encodeURIComponent(id)}`, {
    body: {
      data: {
        type: "campaign",
        id,
        attributes: { definition: compact({ name, archived: archive }) },
      },
    },
  });
  const row = resourceRow(payload);
  const definition = asRecord(attributesOf(row)["definition"]);
  const out = compact({
    updated: id,
    name: asString(definition?.["name"]) ?? name,
    archived: definition?.["archived"] === true ? true : undefined,
    help: ["Run `klaviyo-axi campaigns get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function campaignsDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete campaign ${id}`);

  await ctx.client.request("DELETE", `/api/campaigns/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi campaigns list` to verify"],
  });
  return renderResult(out, json);
}

async function messageClone(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns message clone";
  const { values, positionals } = parseFlags(args, commandPath, MESSAGE_CLONE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const audienceId = requireString(values, "audience-id", commandPath);
  if (audienceId === undefined) {
    throw new AxiError(
      "campaigns message clone requires --audience-id (the audience the clone targets)",
      "VALIDATION_ERROR",
      ["Find audience ids with `klaviyo-axi campaigns get <id>` (audience_ids)"],
    );
  }
  const name = requireString(values, "name", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `clone message ${id} onto audience ${audienceId}`);

  const payload = await ctx.client.request("POST", "/api/campaign-message-clone", {
    body: {
      data: {
        type: "campaign-message",
        id,
        attributes: compact({ id, name }),
        relationships: {
          "campaign-audience": { data: { type: "campaign-audience", id: audienceId } },
        },
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    cloned: asString(row?.["id"]) ?? "ok",
    source: id,
    audience_id: audienceId,
    help: ["Run `klaviyo-axi campaigns message get <new-id>` to verify"],
  });
  return renderResult(out, json);
}

async function messageUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns message update";
  const { values, positionals } = parseFlags(args, commandPath, MESSAGE_UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  const status = oneOf(values, "status", MESSAGE_STATUSES);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const rawDefinition = parseJsonObjectFlag(values, "definition");
  if (name === undefined && status === undefined && rawDefinition === undefined) {
    throw new AxiError(
      "campaigns message update requires at least one of --name, --status, --definition",
      "VALIDATION_ERROR",
      [`Run \`${commandPath} --help\` for usage`],
    );
  }
  // Message updates patch attributes.definition.{name,status,...} (spec body).
  const definition = compact({ ...rawDefinition, name, status });
  requireConfirm(
    values,
    commandPath,
    `update campaign message ${id}${status !== undefined ? ` (status -> ${status})` : ""}`,
  );

  const payload = await ctx.client.request("PATCH", `/api/campaign-messages/${encodeURIComponent(id)}`, {
    body: { data: { type: "campaign-message", id, attributes: { definition } } },
  });
  const row = resourceRow(payload);
  const updated = definitionOf(row);
  const out = compact({
    updated: id,
    name: asString(updated["name"]) ?? name,
    status: asString(updated["status"]) ?? status,
    help: ["Run `klaviyo-axi campaigns message get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function messageDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns message delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete campaign message ${id}`);

  await ctx.client.request("DELETE", `/api/campaign-messages/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi campaigns messages <campaign-id>` to verify"],
  });
  return renderResult(out, json);
}

async function messageSchedule(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns message schedule";
  const { values, positionals } = parseFlags(args, commandPath, SCHEDULE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const at = requireString(values, "at", commandPath);
  if (at === undefined) {
    throw new AxiError("campaigns message schedule requires --at <rfc3339>", "VALIDATION_ERROR", [
      `Example: --at 2026-11-01T09:00:00Z`,
    ]);
  }
  const sendTime = toDateTime(at, "at");
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  // LOUD gate: this queues a real send.
  requireConfirm(
    values,
    commandPath,
    `schedule campaign message ${id} to be SENT to its live audience at ${sendTime} — real emails/SMS will go out to real people at that time`,
  );

  const payload = await ctx.client.request("POST", "/api/campaign-message-schedule", {
    body: {
      data: {
        type: "campaign-message-schedule",
        attributes: { strategy: "static", send_time: sendTime },
        relationships: {
          "campaign-message": { data: { type: "campaign-message", id } },
        },
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    scheduled: asString(row?.["id"]) ?? id,
    send_time: sendTime,
    help: ["Run `klaviyo-axi campaigns send-job <id>` to poll the send once it fires"],
  });
  return renderResult(out, json);
}

async function estimateRefresh(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns estimate refresh";
  const { values, positionals } = parseFlags(args, commandPath, ESTIMATE_REFRESH_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `refresh the recipient estimate for campaign ${id}`);

  const payload = await ctx.client.request("POST", "/api/campaign-recipient-estimation-jobs", {
    body: { data: { type: "campaign-recipient-estimation-job", id } },
  });
  const row = resourceRow(payload);
  const out = compact({
    job_id: asString(row?.["id"]) ?? id,
    status: asString(attributesOf(row)["status"]),
    help: [
      "Poll with `klaviyo-axi campaigns estimate <id>` for the refreshed count",
    ],
  });
  return renderResult(out, json);
}

async function campaignsSend(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns send";
  const { values, positionals } = parseFlags(args, commandPath, SEND_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  // LOUDEST gate: real humans get real email/SMS.
  requireConfirm(
    values,
    commandPath,
    `send campaign ${id} to its ENTIRE live audience — real emails/SMS go out to real people immediately and this cannot be undone`,
  );

  const payload = await ctx.client.request("POST", "/api/campaign-send-jobs", {
    body: { data: { type: "campaign-send-job", id } },
  });
  const row = resourceRow(payload);
  const out = compact({
    send_job: compact({
      id: asString(row?.["id"]) ?? id,
      status: asString(attributesOf(row)["status"]),
    }),
    help: [
      "Run `klaviyo-axi campaigns send-job <id>` to poll send status",
      "Run `klaviyo-axi campaigns cancel <id> --confirm` to stop a send in progress",
    ],
  });
  return renderResult(out, json);
}

async function campaignsCancel(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi campaigns cancel";
  const { values, positionals } = parseFlags(args, commandPath, CANCEL_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `cancel the in-progress send of campaign ${id}`);

  const payload = await ctx.client.request("PATCH", `/api/campaign-send-jobs/${encodeURIComponent(id)}`, {
    body: { data: { type: "campaign-send-job", id, attributes: { action: "cancel" } } },
  });
  const row = resourceRow(payload);
  const out = compact({
    cancelled: id,
    status: asString(attributesOf(row)["status"]),
    help: ["Run `klaviyo-axi campaigns send-job <id>` to verify the send stopped"],
  });
  return renderResult(out, json);
}
