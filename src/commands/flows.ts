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
} from "../lib/args.js";
import { asRecord, asRecordArray, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import { truncateText, truncationHint } from "../lib/truncate.js";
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
  type ResolvedPagination,
} from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

export const FLOWS_HELP = `klaviyo-axi flows - browse flows, actions, messages, and flow reporting

subcommands (read):
  flows list                    browse flows (name/status/trigger filters)
  flows get <id>                one flow: name, status, trigger, tag ids
  flows actions <id>            actions in a flow (cursors)
  flows action get <id>         one action (definition truncated unless --full)
  flows messages <action-id>    messages in an action
  flows message get <id>        one message (definition truncated unless --full)
  flows tags <id>               tags on a flow
  flows report <id>             aggregate flow statistics (read-only POST)
  flows series <id>             flow statistics over time (read-only POST)

subcommands (write, require --confirm):
  flows update <id> --status live|draft|manual
                                set flow status (draft pauses, live sends)
  flows action update <id> --definition <json>
                                replace an action's encoded definition
  flows delete <id>             delete the flow (stops it permanently)
  flows action delete <id>      delete an action from its flow

flows list filters:
  --name-contains <s>           contains(name,"s")
  --name-exact <s>              equals(name,"s")
  --ids a,b,c                   any(id,[...])
  --status live|draft|manual    equals(status,"x")
  --archived true|false         equals(archived,true|false)
  --trigger-type <t>            one of: Metric, Added to List, Unconfigured,
                                Date Based, Price Drop, Low Inventory

report flags (GET-like POST, no --confirm needed):
  --statistics <csv>            required; e.g. opens,open_rate,conversions
  --conversion-metric-id <id>   required; metric used for conversion stats
  --timeframe <key>             e.g. last_30_days, this_month
  --since/--until <datetime>    custom timeframe (both required together)
  --group-by <csv>              e.g. flow_message_id,send_channel
  --filter <expr>               extra and(...) report filter
  --interval daily|hourly|monthly|weekly   (series only, required)

common list flags:
${CURSOR_PAGINATION_HELP}
${QUERY_FLAGS_HELP}

examples:
  klaviyo-axi flows list --name-contains welcome --status live
  klaviyo-axi flows actions ABC123 --limit 50
  klaviyo-axi flows report ABC123 --statistics opens,open_rate \\
      --conversion-metric-id MET123 --timeframe last_30_days
  klaviyo-axi flows update ABC123 --status draft --confirm`;

/** Klaviyo caps flow, flow-action, and flow-message pages at 50. */
const FLOW_PAGE_MAX = 50;

const FLOW_STATUSES = ["live", "draft", "manual"] as const;
const TRIGGER_TYPES = [
  "Metric",
  "Added to List",
  "Unconfigured",
  "Date Based",
  "Price Drop",
  "Low Inventory",
] as const;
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
const REPORT_INTERVALS = ["daily", "hourly", "monthly", "weekly"] as const;

const LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  "name-contains": { type: "string" },
  "name-exact": { type: "string" },
  ids: { type: "string" },
  status: { type: "string" },
  archived: { type: "string" },
  "trigger-type": { type: "string" },
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = {
  full: { type: "boolean" },
  json: { type: "boolean" },
};

const SUBRESOURCE_LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  json: { type: "boolean" },
};

const UPDATE_FLAGS: Record<string, FlagDefinition> = {
  status: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const ACTION_UPDATE_FLAGS: Record<string, FlagDefinition> = {
  definition: { type: "string" },
  full: { type: "boolean" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

const REPORT_FLAGS: Record<string, FlagDefinition> = {
  statistics: { type: "string" },
  "conversion-metric-id": { type: "string" },
  timeframe: { type: "string" },
  since: { type: "string" },
  until: { type: "string" },
  "group-by": { type: "string" },
  filter: { type: "string" },
  json: { type: "boolean" },
};

const SERIES_FLAGS: Record<string, FlagDefinition> = {
  ...REPORT_FLAGS,
  interval: { type: "string" },
};

export async function flowsCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return flowsList(rest, ctx);
    case "get":
      return flowsGet(rest, ctx);
    case "actions":
      return flowsActions(rest, ctx);
    case "action":
      return flowsActionDispatch(rest, ctx);
    case "messages":
      return flowsMessages(rest, ctx);
    case "message":
      return flowsMessageDispatch(rest, ctx);
    case "tags":
      return flowsTags(rest, ctx);
    case "report":
      return flowsReport("flow-values-report", "values", rest, ctx);
    case "series":
      return flowsReport("flow-series-report", "series", rest, ctx);
    case "update":
      return flowsUpdate(rest, ctx);
    case "delete":
      return flowsDelete(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: FLOWS_HELP };
    default:
      throw new AxiError(
        `unknown flows subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi flows --help` to see subcommands"],
      );
  }
}

// ---------------------------------------------------------------------------
// reads
// ---------------------------------------------------------------------------

function flowRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    name: asString(attrs["name"]),
    status: asString(attrs["status"]),
    trigger_type: asString(attrs["trigger_type"]),
    archived: attrs["archived"] === true ? true : undefined,
    updated: asString(attrs["updated"]),
  });
}

async function flowsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi flows list";
  const { values } = parseFlags(args, commandPath, LIST_FLAGS);
  const page = resolvePagination(values);
  if (page.pageSize > FLOW_PAGE_MAX) {
    throw new AxiError(`--limit must be ${FLOW_PAGE_MAX} or less for flows, got: ${page.pageSize}`, "VALIDATION_ERROR");
  }
  const nameContains = requireString(values, "name-contains", commandPath);
  const nameExact = requireString(values, "name-exact", commandPath);
  const ids = splitCsv(values["ids"] as string | undefined);
  const status = oneOf(values, "status", FLOW_STATUSES);
  const archived = flagBoolean(values, "archived", commandPath);
  const triggerType = oneOf(values, "trigger-type", TRIGGER_TYPES);
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const built = mergeFilters(
    rawFilter,
    andFilters([
      nameContains !== undefined ? `contains(name,${quoteFilterValue(nameContains)})` : undefined,
      nameExact !== undefined ? filterEquals("name", nameExact) : undefined,
      filterAny("id", ids),
      status !== undefined ? filterEquals("status", status) : undefined,
      // Klaviyo filter booleans are unquoted.
      archived !== undefined ? `equals(archived,${archived})` : undefined,
      triggerType !== undefined ? filterEquals("trigger_type", triggerType) : undefined,
    ]),
  );

  const payload = await ctx.client.request("GET", "/api/flows", {
    query: {
      ...paginationQuery(page),
      filter: built,
      sort: requireString(values, "sort", commandPath),
      fields: requireString(values, "fields", commandPath),
      include: requireString(values, "include", commandPath),
    },
  });
  const rows = resourceRows(payload).map(flowRow);
  const out = listEnvelope("flows", rows, payload, page, "0 flows", [
    "Run `klaviyo-axi flows get <id>` for one flow",
    "Run `klaviyo-axi flows actions <id>` to browse its steps",
  ]);
  return renderResult(out, json);
}

async function flowsGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi flows get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/flows/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no flow found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi flows list` to see flows",
    ]);
  }
  const attrs = attributesOf(row);
  const out = compact({
    flow: compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      status: asString(attrs["status"]),
      trigger_type: asString(attrs["trigger_type"]),
      archived: attrs["archived"] === true ? true : undefined,
      created: asString(attrs["created"]),
      updated: asString(attrs["updated"]),
    }),
    tag_ids: relationshipIds(row, "tags"),
    help: [
      "Run `klaviyo-axi flows actions <id>` to browse its steps",
      "Run `klaviyo-axi flows report <id> --statistics opens --conversion-metric-id <mid> --timeframe last_30_days` for stats",
    ],
  });
  return renderResult(out, json);
}

function actionTypeOf(row: Record<string, unknown>): string | undefined {
  return asString(asRecord(attributesOf(row)["definition"])?.["type"]);
}

async function flowsActions(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi flows actions";
  const { values, positionals } = parseFlags(args, commandPath, SUBRESOURCE_LIST_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const page = resolvePagination(values);
  if (page.pageSize > FLOW_PAGE_MAX) {
    throw new AxiError(`--limit must be ${FLOW_PAGE_MAX} or less for flow actions, got: ${page.pageSize}`, "VALIDATION_ERROR");
  }
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/flows/${encodeURIComponent(id)}/flow-actions`, {
    query: {
      ...paginationQuery(page),
      filter: rawFilter,
      sort: requireString(values, "sort", commandPath),
      fields: requireString(values, "fields", commandPath),
      include: requireString(values, "include", commandPath),
    },
  });
  const rows = resourceRows(payload).map((row) =>
    compact({
      id: asString(row["id"]),
      type: actionTypeOf(row),
      updated: asString(attributesOf(row)["updated"]),
    }),
  );
  const out = listEnvelope("actions", rows, payload, page, "0 actions in this flow", [
    "Run `klaviyo-axi flows action get <id>` for one action",
    "Run `klaviyo-axi flows messages <action-id>` to browse its messages",
  ]);
  return renderResult(out, json);
}

async function flowsActionDispatch(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "get":
      return flowsActionGet(rest, ctx);
    case "update":
      return flowsActionUpdate(rest, ctx);
    case "delete":
      return flowsActionDelete(rest, ctx);
    case undefined:
      throw new AxiError("flows action requires a subcommand: get, update, delete", "VALIDATION_ERROR", [
        "Run `klaviyo-axi flows --help` to see subcommands",
      ]);
    default:
      throw new AxiError(
        `unknown flows action subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Valid subcommands: get, update, delete"],
      );
  }
}

async function flowsActionGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi flows action get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const full = values["full"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/flow-actions/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no flow action found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi flows actions <flow-id>` to see actions",
    ]);
  }
  const attrs = attributesOf(row);
  const definition = attrs["definition"];
  const definitionJson = definition === undefined ? undefined : JSON.stringify(definition);
  const shownDefinition =
    definitionJson === undefined || full || definitionJson.length <= 800
      ? definition
      : truncateText(definitionJson, 800).value;
  const truncated = definitionJson !== undefined && definitionJson.length > 800 && !full;
  const out = compact({
    action: compact({
      id: asString(row["id"]),
      type: actionTypeOf(row),
      created: asString(attrs["created"]),
      updated: asString(attrs["updated"]),
      definition: shownDefinition,
    }),
    help: [
      "Run `klaviyo-axi flows messages <action-id>` to browse its messages",
      "Run `klaviyo-axi flows action update <id> --definition <json> --confirm` to replace it",
      ...truncationHint(truncated ? 1 : 0),
    ],
  });
  return renderResult(out, json);
}

async function flowsMessages(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi flows messages";
  const { values, positionals } = parseFlags(args, commandPath, SUBRESOURCE_LIST_FLAGS);
  const id = requirePositional(positionals, 0, "action-id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const page = resolvePagination(values);
  if (page.pageSize > FLOW_PAGE_MAX) {
    throw new AxiError(`--limit must be ${FLOW_PAGE_MAX} or less for flow messages, got: ${page.pageSize}`, "VALIDATION_ERROR");
  }
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/flow-actions/${encodeURIComponent(id)}/flow-messages`, {
    query: {
      ...paginationQuery(page),
      filter: rawFilter,
      sort: requireString(values, "sort", commandPath),
      fields: requireString(values, "fields", commandPath),
      include: requireString(values, "include", commandPath),
    },
  });
  const rows = resourceRows(payload).map((row) => {
    const attrs = attributesOf(row);
    const definition = asRecord(attrs["definition"]);
    return compact({
      id: asString(row["id"]),
      name: asString(definition?.["name"]),
      channel: asString(attrs["channel"]),
    });
  });
  const out = listEnvelope("messages", rows, payload, page, "0 messages in this action", [
    "Run `klaviyo-axi flows message get <id>` for one message",
  ]);
  return renderResult(out, json);
}

async function flowsMessageDispatch(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "get":
      return flowsMessageGet(rest, ctx);
    case undefined:
      throw new AxiError("flows message requires a subcommand: get", "VALIDATION_ERROR", [
        "Run `klaviyo-axi flows --help` to see subcommands",
      ]);
    default:
      throw new AxiError(
        `unknown flows message subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Valid subcommands: get"],
      );
  }
}

async function flowsMessageGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi flows message get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const full = values["full"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/flow-messages/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no flow message found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi flows messages <action-id>` to see messages",
    ]);
  }
  const attrs = attributesOf(row);
  const definition = attrs["definition"];
  const definitionJson = definition === undefined ? undefined : JSON.stringify(definition);
  const shownDefinition =
    definitionJson === undefined || full || definitionJson.length <= 800
      ? definition
      : truncateText(definitionJson, 800).value;
  const truncated = definitionJson !== undefined && definitionJson.length > 800 && !full;
  const out = compact({
    message: compact({
      id: asString(row["id"]),
      name: asString(asRecord(definition)?.["name"]),
      channel: asString(attrs["channel"]),
      created: asString(attrs["created"]),
      updated: asString(attrs["updated"]),
      definition: shownDefinition,
    }),
    help: [
      "Run `klaviyo-axi flows actions <flow-id>` to browse sibling actions",
      ...truncationHint(truncated ? 1 : 0),
    ],
  });
  return renderResult(out, json);
}

async function flowsTags(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi flows tags";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/flows/${encodeURIComponent(id)}/tags`);
  const rows = resourceRows(payload).map((row) =>
    compact({ id: asString(row["id"]), name: asString(attributesOf(row)["name"]) }),
  );
  const page: ResolvedPagination = { pageSize: 100 };
  const out = listEnvelope("tags", rows, payload, page, "0 tags on this flow");
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// reports (read-only POST: no --confirm per AXI rules for report queries)
// ---------------------------------------------------------------------------

async function flowsReport(
  reportType: "flow-values-report" | "flow-series-report",
  label: "values" | "series",
  args: string[],
  ctx: CommandContext,
): Promise<AxiRenderable> {
  const isSeries = label === "series";
  const commandPath = `klaviyo-axi flows ${isSeries ? "series" : "report"}`;
  const { values, positionals } = parseFlags(args, commandPath, isSeries ? SERIES_FLAGS : REPORT_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const statistics = splitCsv(requireString(values, "statistics", commandPath) ?? "");
  if (statistics.length === 0) {
    throw new AxiError(`${commandPath} requires --statistics <csv>, e.g. --statistics opens,open_rate`, "VALIDATION_ERROR");
  }
  const conversionMetricId = requireString(values, "conversion-metric-id", commandPath);
  if (conversionMetricId === undefined) {
    throw new AxiError(`${commandPath} requires --conversion-metric-id <id> (metric used for conversion statistics)`, "VALIDATION_ERROR", [
      "Find metric ids with `klaviyo-axi metrics list`",
    ]);
  }
  const timeframeKey = oneOf(values, "timeframe", TIMEFRAME_KEYS);
  const rawSince = requireString(values, "since", commandPath);
  const rawUntil = requireString(values, "until", commandPath);
  const rawFilter = requireString(values, "filter", commandPath);
  const groupBy = splitCsv(values["group-by"] as string | undefined);
  const interval = isSeries ? oneOf(values, "interval", REPORT_INTERVALS) : undefined;
  if (isSeries && interval === undefined) {
    throw new AxiError(`${commandPath} requires --interval <daily|hourly|monthly|weekly>`, "VALIDATION_ERROR");
  }
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  let timeframe: Record<string, string>;
  if (timeframeKey !== undefined) {
    timeframe = { key: timeframeKey };
  } else if (rawSince !== undefined && rawUntil !== undefined) {
    timeframe = { start: toDateTime(rawSince, "since"), end: toDateTime(rawUntil, "until") };
  } else {
    throw new AxiError(
      `${commandPath} needs --timeframe <key> or both --since and --until`,
      "VALIDATION_ERROR",
      [`Run \`${commandPath} --help\` for usage`],
    );
  }

  const flowFilter =
    rawFilter !== undefined
      ? `and(equals(flow_id,${quoteFilterValue(id)}),${rawFilter})`
      : `equals(flow_id,${quoteFilterValue(id)})`;

  const payload = await ctx.client.request("POST", isSeries ? "/api/flow-series-reports" : "/api/flow-values-reports", {
    body: {
      data: {
        type: reportType,
        attributes: compact({
          statistics,
          timeframe,
          conversion_metric_id: conversionMetricId,
          filter: flowFilter,
          group_by: groupBy.length > 0 ? groupBy : undefined,
          interval,
        }),
      },
    },
  });

  const reportAttrs = attributesOf(asRecord(payload?.["data"]));
  const results = asRecordArray(reportAttrs["results"]);
  const rows: Array<Record<string, unknown>> = [];
  if (isSeries) {
    const dateTimes = (reportAttrs["date_times"] as unknown[] | undefined) ?? [];
    for (const result of results) {
      const groupings = asRecord(result["groupings"]) ?? {};
      const statisticsOut = asRecord(result["statistics"]) ?? {};
      const points = dateTimes.length > 0 ? dateTimes.length : 1;
      for (let i = 0; i < points; i += 1) {
        const row: Record<string, unknown> = { ...groupings };
        const dt = dateTimes[i];
        if (typeof dt === "string") row["date"] = dt;
        for (const [key, seriesValues] of Object.entries(statisticsOut)) {
          row[key] = Array.isArray(seriesValues) ? seriesValues[i] : seriesValues;
        }
        rows.push(compact(row));
      }
    }
  } else {
    for (const result of results) {
      const groupings = asRecord(result["groupings"]) ?? {};
      const statisticsOut = asRecord(result["statistics"]) ?? {};
      rows.push(compact({ ...groupings, ...statisticsOut }));
    }
  }
  const out = compact({
    flow_id: id,
    interval,
    count: rows.length,
    ...(rows.length === 0 ? { result: `0 ${label} result rows for this flow` } : { rows }),
    help: [
      "Adjust --statistics or --group-by to reshape the query",
      "Run `klaviyo-axi flows series <id> ...` for per-interval trends",
    ],
  });
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// writes
// ---------------------------------------------------------------------------

async function flowsUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi flows update";
  const { values, positionals } = parseFlags(args, commandPath, UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const status = oneOf(values, "status", FLOW_STATUSES);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (status === undefined) {
    throw new AxiError("flows update requires --status <live|draft|manual> (the only updatable flow field)", "VALIDATION_ERROR");
  }
  requireConfirm(
    values,
    commandPath,
    `set flow ${id} status to "${status}" (${status === "live" ? "resume sending to real people" : status === "draft" ? "pause the flow" : "switch the flow to manual sending"})`,
  );

  const payload = await ctx.client.request("PATCH", `/api/flows/${encodeURIComponent(id)}`, {
    body: { data: { type: "flow", id, attributes: { status } } },
  });
  const row = resourceRow(payload);
  const out = compact({
    updated: id,
    status: asString(attributesOf(row ?? {})["status"]) ?? status,
    help: ["Run `klaviyo-axi flows get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function flowsActionUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi flows action update";
  const { values, positionals } = parseFlags(args, commandPath, ACTION_UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const definition = parseJsonObjectFlag(values, "definition");
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (definition === undefined) {
    throw new AxiError("flows action update requires --definition <json> (the encoded action definition)", "VALIDATION_ERROR", [
      "Fetch the current shape with `klaviyo-axi flows action get <id> --full`",
    ]);
  }
  requireConfirm(values, commandPath, `replace the definition of flow action ${id} (rewrites a step inside a possibly-live flow)`);

  const payload = await ctx.client.request("PATCH", `/api/flow-actions/${encodeURIComponent(id)}`, {
    body: { data: { type: "flow-action", id, attributes: { definition } } },
  });
  const row = resourceRow(payload);
  const out = compact({
    updated: id,
    type: row !== undefined ? actionTypeOf(row) : undefined,
    help: ["Run `klaviyo-axi flows action get <id> --full` to verify"],
  });
  return renderResult(out, json);
}

async function flowsDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi flows delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete flow ${id} (deleting stops the flow permanently and discards its future reporting)`);

  await ctx.client.request("DELETE", `/api/flows/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi flows list` to verify"],
  });
  return renderResult(out, json);
}

async function flowsActionDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi flows action delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete flow action ${id} (removes this step from its flow)`);

  await ctx.client.request("DELETE", `/api/flow-actions/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi flows actions <flow-id>` to verify"],
  });
  return renderResult(out, json);
}

/** Parse "true"/"false" flag text into a boolean (anything else fails loud). */
function flagBoolean(
  values: Record<string, unknown>,
  flagName: string,
  commandPath: string,
): boolean | undefined {
  const raw = values[flagName];
  if (raw === undefined) return undefined;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new AxiError(`--${flagName} must be true or false, got: ${raw}`, "VALIDATION_ERROR", [
    `Run \`${commandPath} --help\` for usage`,
  ]);
}
