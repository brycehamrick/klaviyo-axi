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
  filterCompare,
  filterEquals,
  listEnvelope,
  mergeFilters,
  paginationQuery,
  PAGINATION_FLAGS,
  QUERY_FLAGS,
  QUERY_FLAGS_HELP,
  relationshipIds,
  resolvePagination,
  resourceRow,
  resourceRows,
  toDateTime,
} from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

export const SEGMENTS_HELP = `klaviyo-axi segments - manage segments (rule-based audiences)

subcommands (read):
  segments list              browse segments (name/id/flag filters; page max 10)
  segments get <id>          one segment: name, definition, flags, profile count
  segments profiles <id>     profiles currently in a segment (cursors)
  segments tags <id>         tags on a segment
  segments flows <id>        flows triggered by segment membership
  segments report <id>       segment analytics values (read-only POST)

subcommands (write, require --confirm):
  segments create --name <n> --definition <json>   new segment (condition_groups)
  segments update <id> [--name] [--definition <json>] [--starred true|false]
                                                  [--active true|false]
  segments delete <id>                             delete the segment

report flags:
  --statistics <csv>       total_members, members_added, members_removed,
                           net_members_changed (required)
  --timeframe <key>        e.g. last_7_days, last_30_days (default), this_month
  --start / --end          custom timeframe (YYYY-MM-DD or RFC 3339), instead
                           of --timeframe
  --filter <expr>          extra raw report filter, ANDed with the segment id

common list flags:
${CURSOR_PAGINATION_HELP}
${QUERY_FLAGS_HELP}

examples:
  klaviyo-axi segments list --is-active true --limit 10
  klaviyo-axi segments get abc123
  klaviyo-axi segments profiles abc123 --limit 50
  klaviyo-axi segments report abc123 --statistics total_members --timeframe last_90_days
  klaviyo-axi segments create --name "Big spenders" --definition '{"condition_groups":[{"conditions":[]}]}' --confirm`;

/** Klaviyo caps segments list pages at 10 (revision 2026-10-15). */
const SEGMENT_PAGE_MAX = 10;

const SEGMENT_LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  "name-exact": { type: "string" },
  ids: { type: "string" },
  "is-active": { type: "string" },
  "is-starred": { type: "string" },
  "created-after": { type: "string" },
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" }, full: { type: "boolean" } };

const PROFILES_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  json: { type: "boolean" },
};

const REPORT_FLAGS: Record<string, FlagDefinition> = {
  statistics: { type: "string" },
  timeframe: { type: "string" },
  start: { type: "string" },
  end: { type: "string" },
  filter: { type: "string" },
  json: { type: "boolean" },
};

const CREATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  definition: { type: "string" },
  starred: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const UPDATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  definition: { type: "string" },
  starred: { type: "string" },
  active: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

/** Segment values report statistics (SegmentValuesRequestDTO). */
const SEGMENT_STATISTICS = ["members_added", "members_removed", "net_members_changed", "total_members"] as const;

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

export async function segmentsCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return segmentsList(rest, ctx);
    case "get":
      return segmentsGet(rest, ctx);
    case "profiles":
      return segmentsProfiles(rest, ctx);
    case "tags":
      return segmentsTags(rest, ctx);
    case "flows":
      return segmentsFlows(rest, ctx);
    case "report":
      return segmentsReport(rest, ctx);
    case "create":
      return segmentsCreate(rest, ctx);
    case "update":
      return segmentsUpdate(rest, ctx);
    case "delete":
      return segmentsDelete(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: SEGMENTS_HELP };
    default:
      throw new AxiError(
        `unknown segments subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi segments --help` to see subcommands"],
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

/** Validate the segment definition body shape ({condition_groups: [...]}). */
function requireSegmentDefinition(values: FlagValues, commandPath: string): Record<string, unknown> {
  const definition = parseJsonObjectFlag(values, "definition");
  if (definition === undefined) {
    throw new AxiError(`--definition is required (JSON object with a condition_groups array)`, "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  if (!Array.isArray(definition["condition_groups"])) {
    throw new AxiError(
      `--definition must be a JSON object with a "condition_groups" array, got: ${JSON.stringify(definition).slice(0, 120)}`,
      "VALIDATION_ERROR",
      [`Example: '{"condition_groups":[{"conditions":[...]}]}'`],
    );
  }
  return definition;
}

function segmentListRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    name: asString(attrs["name"]),
    is_active: attrs["is_active"] === true ? true : undefined,
    created: asString(attrs["created"]),
  });
}

async function segmentsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi segments list";
  const { values } = parseFlags(args, commandPath, SEGMENT_LIST_FLAGS);
  const page = resolvePagination(values, { pageSize: SEGMENT_PAGE_MAX });
  if (values["limit"] !== undefined && page.pageSize > SEGMENT_PAGE_MAX) {
    throw new AxiError(
      `--limit must be ${SEGMENT_PAGE_MAX} or less for segments (Klaviyo page maximum), got: ${page.pageSize}`,
      "VALIDATION_ERROR",
    );
  }
  const nameExact = requireString(values, "name-exact", commandPath);
  const ids = splitCsv(values["ids"] as string | undefined);
  const isActive = boolFlag(values, "is-active");
  const isStarred = boolFlag(values, "is-starred");
  const createdAfter = requireString(values, "created-after", commandPath);
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const built = mergeFilters(
    rawFilter,
    andFilters([
      nameExact !== undefined ? filterEquals("name", nameExact) : undefined,
      filterAny("id", ids),
      isActive !== undefined ? `equals(is_active,${isActive})` : undefined,
      isStarred !== undefined ? `equals(is_starred,${isStarred})` : undefined,
      createdAfter !== undefined
        ? filterCompare("greater-than", "created", toDateTime(createdAfter, "created-after"))
        : undefined,
    ]),
  );

  const payload = await ctx.client.request("GET", "/api/segments", {
    query: {
      ...paginationQuery(page),
      filter: built,
      sort: requireString(values, "sort", commandPath),
      fields: requireString(values, "fields", commandPath),
      include: requireString(values, "include", commandPath),
    },
  });
  const rows = resourceRows(payload).map(segmentListRow);
  const out = listEnvelope("segments", rows, payload, page, "0 segments", [
    "Run `klaviyo-axi segments get <id>` for one segment",
    "Run `klaviyo-axi segments profiles <id>` to browse members",
  ]);
  return renderResult(out, json);
}

async function segmentsGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi segments get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  const full = values["full"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/segments/${encodeURIComponent(id)}`, {
    query: { "additional-fields[segment]": "profile_count" },
  });
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no segment found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi segments list` to see segments",
    ]);
  }
  const attrs = attributesOf(row);
  const definition = attrs["definition"];
  const definitionText =
    definition === undefined
      ? undefined
      : truncateText(JSON.stringify(definition), full ? Number.MAX_SAFE_INTEGER : 240).value;
  const out = compact({
    segment: compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      is_active: attrs["is_active"] === true ? true : undefined,
      is_starred: attrs["is_starred"] === true ? true : undefined,
      is_processing: attrs["is_processing"] === true ? true : undefined,
      profile_count: attrs["profile_count"],
      created: asString(attrs["created"]),
      updated: asString(attrs["updated"]),
      definition: definitionText,
    }),
    tag_ids: relationshipIds(row, "tags"),
    help: [
      "Run `klaviyo-axi segments profiles <id>` to browse members",
      "Run `klaviyo-axi segments report <id> --statistics total_members` for analytics",
    ],
  });
  return renderResult(out, json);
}

async function segmentsProfiles(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi segments profiles";
  const { values, positionals } = parseFlags(args, commandPath, PROFILES_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const page = resolvePagination(values);
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/segments/${encodeURIComponent(id)}/profiles`, {
    query: {
      ...paginationQuery(page),
      filter: rawFilter,
      sort: requireString(values, "sort", commandPath),
    },
  });
  const rows = resourceRows(payload).map((row) => {
    const attrs = attributesOf(row);
    return compact({
      id: asString(row["id"]),
      email: asString(attrs["email"]),
      name:
        [asString(attrs["first_name"]), asString(attrs["last_name"])]
          .filter((p): p is string => p !== undefined)
          .join(" ") || undefined,
      created: asString(attrs["created"]),
    });
  });
  const out = listEnvelope("profiles", rows, payload, page, "0 profiles in this segment", [
    "Run `klaviyo-axi profiles get <id>` for one profile",
  ]);
  return renderResult(out, json);
}

async function segmentsTags(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi segments tags";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/segments/${encodeURIComponent(id)}/tags`);
  const rows = resourceRows(payload).map((row) =>
    compact({ id: asString(row["id"]), name: asString(attributesOf(row)["name"]) }),
  );
  const out = listEnvelope("tags", rows, payload, { pageSize: 100 }, "0 tags on this segment");
  return renderResult(out, json);
}

async function segmentsFlows(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi segments flows";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/segments/${encodeURIComponent(id)}/flow-triggers`);
  const rows = resourceRows(payload).map((row) => {
    const attrs = attributesOf(row);
    return compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      status: asString(attrs["status"]),
      archived: attrs["archived"] === true ? true : undefined,
    });
  });
  const out = listEnvelope("flows", rows, payload, { pageSize: 100 }, "0 flows triggered by this segment", [
    "Run `klaviyo-axi flows get <id>` for flow detail",
  ]);
  return renderResult(out, json);
}

/**
 * Read-only analytics query: POST /api/segment-values-reports. Report queries
 * are POSTs but read-only, so no --confirm (AGENTS.md).
 */
async function segmentsReport(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi segments report";
  const { values, positionals } = parseFlags(args, commandPath, REPORT_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const statistics = requireEnumCsv(values, "statistics", SEGMENT_STATISTICS, commandPath);
  const timeframe = resolveReportTimeframe(values, commandPath);
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const filter = mergeFilters(rawFilter, filterEquals("segment_id", id));
  const payload = await ctx.client.request("POST", "/api/segment-values-reports", {
    body: {
      data: {
        type: "segment-values-report",
        attributes: compact({ statistics, timeframe, filter }),
      },
    },
  });
  const row = resourceRow(payload);
  const rows = asRecordArray(attributesOf(row)["results"]);
  const out: Record<string, unknown> = { count: rows.length, results: rows };
  if (rows.length === 0) {
    out["result"] = "0 segment values rows";
  }
  out["help"] = [
    "Statistics come from the segment-values-report endpoint; values are point-in-time",
    "Try `--statistics total_members,members_added` for trend data",
  ];
  return renderResult(out, json);
}

async function segmentsCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi segments create";
  const { values } = parseFlags(args, commandPath, CREATE_FLAGS);
  const name = requireString(values, "name", commandPath);
  if (name === undefined) {
    throw new AxiError("segments create requires --name", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  const definition = requireSegmentDefinition(values, commandPath);
  const starred = boolFlag(values, "starred");
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `create segment "${name}"`);

  const payload = await ctx.client.request("POST", "/api/segments", {
    body: {
      data: {
        type: "segment",
        attributes: compact({ name, definition, is_starred: starred }),
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    name,
    help: [
      "Run `klaviyo-axi segments get <id>` to verify",
      "Run `klaviyo-axi segments profiles <id>` once Klaviyo finishes building it",
    ],
  });
  return renderResult(out, json);
}

async function segmentsUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi segments update";
  const { values, positionals } = parseFlags(args, commandPath, UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  const rawDefinition = values["definition"] as string | undefined;
  const starred = boolFlag(values, "starred");
  const active = boolFlag(values, "active");
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (name === undefined && rawDefinition === undefined && starred === undefined && active === undefined) {
    throw new AxiError(
      "segments update requires at least one of --name, --definition, --starred, --active",
      "VALIDATION_ERROR",
      [`Run \`${commandPath} --help\` for usage`],
    );
  }
  const definition =
    rawDefinition === undefined ? undefined : requireSegmentDefinition(values, commandPath);
  requireConfirm(
    values,
    commandPath,
    `update segment ${id}${name !== undefined ? ` (name -> "${name}")` : ""}`,
  );

  const payload = await ctx.client.request("PATCH", `/api/segments/${encodeURIComponent(id)}`, {
    body: {
      data: {
        type: "segment",
        id,
        attributes: compact({ name, definition, is_starred: starred, is_active: active }),
      },
    },
  });
  const row = asRecord(payload?.["data"]);
  const out = compact({
    updated: id,
    name: asString(attributesOf(row)["name"]) ?? name,
    help: ["Run `klaviyo-axi segments get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function segmentsDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi segments delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete segment ${id} (profiles are NOT deleted)`);

  await ctx.client.request("DELETE", `/api/segments/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi segments list` to verify"],
  });
  return renderResult(out, json);
}
