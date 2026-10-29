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
import { asNumberArray, asRecord, asRecordArray, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import { truncateText, truncationHint } from "../lib/truncate.js";
import {
  attributesOf,
  CURSOR_PAGINATION_HELP,
  filterEquals,
  listEnvelope,
  mergeFilters,
  andFilters,
  PAGINATION_FLAGS,
  QUERY_FLAGS_HELP,
  resourceRow,
  resourceRows,
  toDateTime,
  type ResolvedPagination,
} from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

export const METRICS_HELP = `klaviyo-axi metrics - browse metrics, aggregate analytics, custom + mapped metrics

subcommands (read):
  metrics list                          browse metrics (integration filters)
  metrics get <id>                      one metric: name, integration, dates
  metrics properties <id>               properties recorded on a metric
  metrics report <id>                   aggregate one metric (read-only POST)

subcommands (custom metrics, write requires --confirm):
  metrics custom list                   custom (combined) metrics
  metrics custom get <id>               one custom metric with definition
  metrics custom create --name <n> --definition <json>
  metrics custom update <id> [--name] [--definition <json>]
  metrics custom delete <id>

subcommands (mapped metrics):
  metrics mapped list                   analytics mapping types and targets
  metrics mapped get <type>             one mapping (e.g. revenue)
  metrics mapped update <type> --metric-id <id> | --custom-metric-id <id>
                                        retarget a mapping (--confirm)

metrics list filters:
  --integration-name <s>                equals(integration.name,"x")
  --integration-category <s>            equals(integration.category,"x")

report flags (analytics workhorse; read-only POST, no --confirm):
  --measurements <csv>                  required; count, sum_value, unique
  --since/--until <datetime>            required unless --filter carries a
                                        datetime range; YYYY-MM-DD ok
  --interval day|hour|week|month        bucket size (default day)
  --by <csv>                            group dims, e.g. $message,Email Domain
  --filter <expr>                       extra raw filter entry
  --timezone <tz>                       e.g. America/New_York
  --sort <key>                          e.g. -count

common list flags:
${CURSOR_PAGINATION_HELP}
  --filter <expr> / --fields <a,b,c> / --include <a,b> also apply

examples:
  klaviyo-axi metrics list --integration-name "Klaviyo"
  klaviyo-axi metrics report MET123 --measurements count,sum_value \\
      --since 2026-01-01 --until 2026-02-01 --interval week
  klaviyo-axi metrics custom create --name "Combined purchases" \\
      --definition '{"aggregation_method":"value","metric_groups":[...]}' --confirm
  klaviyo-axi metrics mapped update revenue --metric-id MET123 --confirm`;

const MAPPING_TYPES = [
  "added_to_cart",
  "cancelled_sales",
  "ordered_product",
  "refunded_sales",
  "revenue",
  "started_checkout",
  "viewed_product",
] as const;
const MEASUREMENTS = ["count", "sum_value", "unique"] as const;
const AGGREGATE_INTERVALS = ["day", "hour", "week", "month"] as const;

const LIST_FLAGS: Record<string, FlagDefinition> = {
  cursor: { type: "string" },
  filter: { type: "string" },
  fields: { type: "string" },
  include: { type: "string" },
  "integration-name": { type: "string" },
  "integration-category": { type: "string" },
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = {
  full: { type: "boolean" },
  json: { type: "boolean" },
};

const PROPERTIES_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" } };

const REPORT_FLAGS: Record<string, FlagDefinition> = {
  measurements: { type: "string" },
  since: { type: "string" },
  until: { type: "string" },
  interval: { type: "string" },
  by: { type: "string" },
  filter: { type: "string" },
  timezone: { type: "string" },
  sort: { type: "string" },
  json: { type: "boolean" },
};

const CUSTOM_LIST_FLAGS: Record<string, FlagDefinition> = {
  fields: { type: "string" },
  include: { type: "string" },
  json: { type: "boolean" },
};

const CUSTOM_CREATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  definition: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const CUSTOM_UPDATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  definition: { type: "string" },
  full: { type: "boolean" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const MAPPED_UPDATE_FLAGS: Record<string, FlagDefinition> = {
  "metric-id": { type: "string" },
  "custom-metric-id": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

export async function metricsCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return metricsList(rest, ctx);
    case "get":
      return metricsGet(rest, ctx);
    case "properties":
      return metricsProperties(rest, ctx);
    case "report":
      return metricsReport(rest, ctx);
    case "custom":
      return metricsCustomDispatch(rest, ctx);
    case "mapped":
      return metricsMappedDispatch(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: METRICS_HELP };
    default:
      throw new AxiError(
        `unknown metrics subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi metrics --help` to see subcommands"],
      );
  }
}

// ---------------------------------------------------------------------------
// reads
// ---------------------------------------------------------------------------

function metricRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  const integration = asRecord(attrs["integration"]);
  return compact({
    id: asString(row["id"]),
    name: asString(attrs["name"]),
    integration: asString(integration?.["name"]),
    created: asString(attrs["created"]),
  });
}

async function metricsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi metrics list";
  const { values } = parseFlags(args, commandPath, LIST_FLAGS);
  // Klaviyo's metrics endpoint pages with page[cursor] only (no page[size],
  // no sort), so --limit is intentionally not a flag here.
  const cursor = typeof values["cursor"] === "string" ? (values["cursor"] as string) : undefined;
  const integrationName = requireString(values, "integration-name", commandPath);
  const integrationCategory = requireString(values, "integration-category", commandPath);
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const filter = mergeFilters(
    rawFilter,
    andFilters([
      integrationName !== undefined ? filterEquals("integration.name", integrationName) : undefined,
      integrationCategory !== undefined ? filterEquals("integration.category", integrationCategory) : undefined,
    ]),
  );
  const payload = await ctx.client.request("GET", "/api/metrics", {
    query: {
      "page[cursor]": cursor,
      filter,
      fields: requireString(values, "fields", commandPath),
      include: requireString(values, "include", commandPath),
    },
  });
  const rows = resourceRows(payload).map(metricRow);
  const page: ResolvedPagination = { pageSize: 20, cursor };
  const out = listEnvelope("metrics", rows, payload, page, "0 metrics", [
    "Run `klaviyo-axi metrics get <id>` for one metric",
    "Run `klaviyo-axi metrics report <id> --measurements count --since <date> --until <date>` for analytics",
  ]);
  return renderResult(out, json);
}

async function metricsGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi metrics get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/metrics/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no metric found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi metrics list` to see metrics",
    ]);
  }
  const attrs = attributesOf(row);
  const integration = asRecord(attrs["integration"]);
  const out = compact({
    metric: compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      integration_name: asString(integration?.["name"]),
      integration_category: asString(integration?.["category"]),
      created: asString(attrs["created"]),
      updated: asString(attrs["updated"]),
    }),
    help: [
      "Run `klaviyo-axi metrics properties <id>` for recorded properties",
      "Run `klaviyo-axi metrics report <id> --measurements count --since <date> --until <date>` for analytics",
    ],
  });
  return renderResult(out, json);
}

async function metricsProperties(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi metrics properties";
  const { values, positionals } = parseFlags(args, commandPath, PROPERTIES_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/metrics/${encodeURIComponent(id)}/metric-properties`);
  const rows = resourceRows(payload).map((row) => {
    const attrs = attributesOf(row);
    return compact({
      id: asString(row["id"]),
      name: asString(attrs["label"]),
      property: asString(attrs["property"]),
      datatype: asString(attrs["inferred_type"]),
    });
  });
  const page: ResolvedPagination = { pageSize: 100 };
  const out = listEnvelope("properties", rows, payload, page, "0 properties recorded on this metric", [
    "Use properties in raw event filters: equals(properties.<property>,\"value\")",
  ]);
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// report (analytics workhorse)
// ---------------------------------------------------------------------------

async function metricsReport(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi metrics report";
  const { values, positionals } = parseFlags(args, commandPath, REPORT_FLAGS);
  const metricId = requirePositional(positionals, 0, "metric-id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const measurementsRaw = splitCsv(requireString(values, "measurements", commandPath) ?? "");
  const measurements = measurementsRaw.map((measurement) => {
    if (!(MEASUREMENTS as readonly string[]).includes(measurement)) {
      throw new AxiError(`--measurements entries must be one of: ${MEASUREMENTS.join(", ")} (got: ${measurement})`, "VALIDATION_ERROR");
    }
    return measurement as (typeof MEASUREMENTS)[number];
  });
  if (measurements.length === 0) {
    throw new AxiError(`metrics report requires --measurements <csv> (${MEASUREMENTS.join(", ")})`, "VALIDATION_ERROR");
  }
  const since = requireString(values, "since", commandPath);
  const until = requireString(values, "until", commandPath);
  const rawFilter = requireString(values, "filter", commandPath);
  const interval = oneOf(values, "interval", AGGREGATE_INTERVALS);
  const by = splitCsv(values["by"] as string | undefined);
  const timezone = requireString(values, "timezone", commandPath);
  const sort = requireString(values, "sort", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  // The metric-aggregates endpoint requires a datetime range in its filter
  // list; build it from --since/--unless the raw filter already carries one.
  const filterEntries: string[] = [];
  if (since !== undefined) filterEntries.push(`greater-or-equal(datetime,${toDateTime(since, "since")})`);
  if (until !== undefined) filterEntries.push(`less-than(datetime,${toDateTime(until, "until")})`);
  if (rawFilter !== undefined) filterEntries.push(rawFilter);
  if (filterEntries.length === 0) {
    throw new AxiError(
      "metrics report needs a datetime range: pass --since and --until (or a raw --filter with datetime bounds)",
      "VALIDATION_ERROR",
      [`Example: --since 2026-01-01 --until 2026-02-01`],
    );
  }
  if (since === undefined && until === undefined) {
    throw new AxiError(
      "--since and --until are required unless --filter already bounds datetime",
      "VALIDATION_ERROR",
    );
  }

  const payload = await ctx.client.request("POST", "/api/metric-aggregates", {
    body: {
      data: {
        type: "metric-aggregate",
        attributes: compact({
          metric_id: metricId,
          measurements,
          filter: filterEntries,
          interval,
          by: by.length > 0 ? by : undefined,
          timezone,
          sort,
        }),
      },
    },
  });

  const attrs = attributesOf(asRecord(payload?.["data"]));
  const dateList = (attrs["dates"] as unknown[] | undefined) ?? [];
  const dataRows = asRecordArray(attrs["data"]);
  const rows: Array<Record<string, unknown>> = [];
  const dimensional = dataRows.some((row) => (row["dimensions"] as unknown[] | undefined)?.length);
  if (dimensional) {
    for (const row of dataRows) {
      const dimensions = (row["dimensions"] as unknown[] | undefined) ?? [];
      const measurementsOut = asRecord(row["measurements"]) ?? {};
      const out: Record<string, unknown> = { group: dimensions.join(" / ") };
      for (const [key, seriesValues] of Object.entries(measurementsOut)) {
        const numbers = asNumberArray(seriesValues);
        out[key] = numbers !== undefined ? numbers.reduce((sum, n) => sum + n, 0) : seriesValues;
      }
      rows.push(compact(out));
    }
  } else {
    // Plain time series: zip dates with each measurement's value array.
    const seriesRow = dataRows[0];
    const measurementsOut = asRecord(seriesRow?.["measurements"]) ?? {};
    const points = dataRows.length === 0 ? 0 : dateList.length > 0 ? dateList.length : 1;
    for (let i = 0; i < points; i += 1) {
      const out: Record<string, unknown> = {};
      const date = dateList[i];
      if (typeof date === "string") out["date"] = date;
      for (const [key, seriesValues] of Object.entries(measurementsOut)) {
        out[key] = Array.isArray(seriesValues) ? seriesValues[i] : seriesValues;
      }
      rows.push(compact(out));
    }
  }
  const out = compact({
    metric_id: metricId,
    interval,
    count: rows.length,
    ...(rows.length === 0 ? { result: "0 result rows for this query" } : { rows }),
    help: [
      "Add --by <dimension> to group, e.g. --by $message",
      "Run `klaviyo-axi metrics properties <id>` to see filterable property names",
    ],
  });
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// custom metrics
// ---------------------------------------------------------------------------

async function metricsCustomDispatch(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return metricsCustomList(rest, ctx);
    case "get":
      return metricsCustomGet(rest, ctx);
    case "create":
      return metricsCustomCreate(rest, ctx);
    case "update":
      return metricsCustomUpdate(rest, ctx);
    case "delete":
      return metricsCustomDelete(rest, ctx);
    case undefined:
      throw new AxiError("metrics custom requires a subcommand: list, get, create, update, delete", "VALIDATION_ERROR", [
        "Run `klaviyo-axi metrics --help` to see subcommands",
      ]);
    default:
      throw new AxiError(
        `unknown metrics custom subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Valid subcommands: list, get, create, update, delete"],
      );
  }
}

function customMetricRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    name: asString(attrs["name"]),
    created: asString(attrs["created"]),
  });
}

async function metricsCustomList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi metrics custom list";
  const { values } = parseFlags(args, commandPath, CUSTOM_LIST_FLAGS);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", "/api/custom-metrics", {
    query: {
      fields: requireString(values, "fields", commandPath),
      include: requireString(values, "include", commandPath),
    },
  });
  const rows = resourceRows(payload).map(customMetricRow);
  const page: ResolvedPagination = { pageSize: 100 };
  const out = listEnvelope("custom_metrics", rows, payload, page, "0 custom metrics", [
    "Run `klaviyo-axi metrics custom get <id>` for one custom metric",
    "Run `klaviyo-axi metrics custom create --name <n> --definition <json> --confirm` to add one",
  ]);
  return renderResult(out, json);
}

async function metricsCustomGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi metrics custom get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const full = values["full"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/custom-metrics/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no custom metric found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi metrics custom list` to see custom metrics",
    ]);
  }
  const attrs = attributesOf(row);
  const definition = attrs["definition"];
  const definitionJson = definition === undefined ? undefined : JSON.stringify(definition);
  const truncated = definitionJson !== undefined && definitionJson.length > 800 && !full;
  const shownDefinition =
    definitionJson === undefined || !truncated ? definition : truncateText(definitionJson, 800).value;
  const out = compact({
    custom_metric: compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      created: asString(attrs["created"]),
      updated: asString(attrs["updated"]),
      definition: shownDefinition,
    }),
    help: [
      "Run `klaviyo-axi metrics custom update <id> --definition <json> --confirm` to change it",
      ...truncationHint(truncated ? 1 : 0),
    ],
  });
  return renderResult(out, json);
}

async function metricsCustomCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi metrics custom create";
  const { values } = parseFlags(args, commandPath, CUSTOM_CREATE_FLAGS);
  const name = requireString(values, "name", commandPath);
  if (name === undefined) {
    throw new AxiError("metrics custom create requires --name <n> (unique across the account)", "VALIDATION_ERROR");
  }
  const definition = parseJsonObjectFlag(values, "definition");
  if (definition === undefined) {
    throw new AxiError("metrics custom create requires --definition <json> (aggregation_method + metric_groups)", "VALIDATION_ERROR", [
      `Example: --definition '{"aggregation_method":"value","metric_groups":[{"metric_id":"<id>"}]}'`,
    ]);
  }
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `create custom metric "${name}" (changes analytics derived from it)`);

  const payload = await ctx.client.request("POST", "/api/custom-metrics", {
    body: { data: { type: "custom-metric", attributes: { name, definition } } },
  });
  const row = resourceRow(payload);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    name,
    help: [
      "Run `klaviyo-axi metrics custom get <id>` to verify",
      "Run `klaviyo-axi metrics mapped update <type> --custom-metric-id <id> --confirm` to map it",
    ],
  });
  return renderResult(out, json);
}

async function metricsCustomUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi metrics custom update";
  const { values, positionals } = parseFlags(args, commandPath, CUSTOM_UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  const definition = parseJsonObjectFlag(values, "definition");
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (name === undefined && definition === undefined) {
    throw new AxiError("metrics custom update requires --name and/or --definition", "VALIDATION_ERROR");
  }
  requireConfirm(values, commandPath, `update custom metric ${id} (changes analytics derived from it)`);

  const payload = await ctx.client.request("PATCH", `/api/custom-metrics/${encodeURIComponent(id)}`, {
    body: { data: { type: "custom-metric", id, attributes: compact({ name, definition }) } },
  });
  const row = resourceRow(payload);
  const out = compact({
    updated: id,
    name: asString(attributesOf(row ?? {})["name"]) ?? name,
    help: ["Run `klaviyo-axi metrics custom get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function metricsCustomDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi metrics custom delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete custom metric ${id} (analytics using it stop resolving)`);

  await ctx.client.request("DELETE", `/api/custom-metrics/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi metrics custom list` to verify"],
  });
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// mapped metrics
// ---------------------------------------------------------------------------

async function metricsMappedDispatch(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return metricsMappedList(rest, ctx);
    case "get":
      return metricsMappedGet(rest, ctx);
    case "update":
      return metricsMappedUpdate(rest, ctx);
    case undefined:
      throw new AxiError("metrics mapped requires a subcommand: list, get, update", "VALIDATION_ERROR", [
        "Run `klaviyo-axi metrics --help` to see subcommands",
      ]);
    default:
      throw new AxiError(
        `unknown metrics mapped subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Valid subcommands: list, get, update"],
      );
  }
}

function mappedMetricRow(row: Record<string, unknown>): Record<string, unknown> {
  const relationships = asRecord(row["relationships"]);
  const metricRel = asRecord(relationships?.["metric"]);
  const customRel = asRecord(relationships?.["custom-metric"]);
  return compact({
    id: asString(row["id"]),
    metric_id: asString(asRecord(metricRel?.["data"])?.["id"]),
    custom_metric_id: asString(asRecord(customRel?.["data"])?.["id"]),
    updated: asString(attributesOf(row)["updated"]),
  });
}

async function metricsMappedList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi metrics mapped list";
  const { values } = parseFlags(args, commandPath, CUSTOM_LIST_FLAGS);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", "/api/mapped-metrics");
  const rows = resourceRows(payload).map(mappedMetricRow);
  const page: ResolvedPagination = { pageSize: 100 };
  const out = listEnvelope("mapped_metrics", rows, payload, page, "0 mapped metrics", [
    "Run `klaviyo-axi metrics mapped update <type> --metric-id <id> --confirm` to retarget one",
  ]);
  return renderResult(out, json);
}

async function metricsMappedGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi metrics mapped get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "type", commandPath);
  oneOf({ type: id }, "type", MAPPING_TYPES);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/mapped-metrics/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no mapped metric found with id ${id}`, "NOT_FOUND", [
      `Valid mapping types: ${MAPPING_TYPES.join(", ")}`,
    ]);
  }
  const out = compact({
    mapped_metric: mappedMetricRow(row),
    help: [
      "Run `klaviyo-axi metrics mapped update <type> --metric-id <id> --confirm` to retarget it",
    ],
  });
  return renderResult(out, json);
}

async function metricsMappedUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi metrics mapped update";
  const { values, positionals } = parseFlags(args, commandPath, MAPPED_UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "type", commandPath);
  oneOf({ type: id }, "type", MAPPING_TYPES);
  forbidExtraPositionals(positionals, 1, commandPath);
  const metricId = requireString(values, "metric-id", commandPath);
  const customMetricId = requireString(values, "custom-metric-id", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (metricId === undefined && customMetricId === undefined) {
    throw new AxiError("metrics mapped update requires --metric-id and/or --custom-metric-id", "VALIDATION_ERROR", [
      `Valid mapping types: ${MAPPING_TYPES.join(", ")}`,
    ]);
  }
  requireConfirm(values, commandPath, `retarget the "${id}" analytics mapping (changes what Klaviyo counts as ${id.replace(/_/g, " ")})`);

  const payload = await ctx.client.request("PATCH", `/api/mapped-metrics/${encodeURIComponent(id)}`, {
    body: {
      data: {
        type: "mapped-metric",
        id,
        relationships: compact({
          metric: metricId !== undefined ? { data: { type: "metric", id: metricId } } : undefined,
          "custom-metric":
            customMetricId !== undefined ? { data: { type: "custom-metric", id: customMetricId } } : undefined,
        }),
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    updated: id,
    ...(row !== undefined ? { mapped_metric: mappedMetricRow(row) } : {}),
    help: ["Run `klaviyo-axi metrics mapped get <type>` to verify"],
  });
  return renderResult(out, json);
}
