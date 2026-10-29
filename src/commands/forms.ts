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
import { asRecord, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import { truncateText } from "../lib/truncate.js";
import {
  attributesOf,
  CURSOR_PAGINATION_HELP,
  filterAny,
  filterEquals,
  listEnvelope,
  mergeFilters,
  andFilters,
  paginationQuery,
  PAGINATION_FLAGS,
  QUERY_FLAGS,
  QUERY_FLAGS_HELP,
  quoteFilterValue,
  relationshipIds,
  resolvePagination,
  resourceRow,
  resourceRows,
} from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

export const FORMS_HELP = `klaviyo-axi forms - manage signup forms

subcommands (read):
  forms list                          browse forms (name/status/id filters)
  forms get <id>                      one form (definition truncated; --full)
  forms versions <id>                 form versions (type, status, created)
  forms version get <id>              one form version
  forms report <id>                   analytics values for a form (no --confirm needed)
  forms series <id>                   analytics series over time (read-only)

subcommands (write, require --confirm):
  forms create --name <n> --definition <json> [--ab-test]     new draft form
  forms update <id> --name <n>                                 rename
  forms delete <id>                                            delete the form
  forms publish <id>                    MAKES THE FORM LIVE ON YOUR SITE
  forms unpublish <id>                  takes a live form off your site

common list flags:
${CURSOR_PAGINATION_HELP}
${QUERY_FLAGS_HELP}

examples:
  klaviyo-axi forms list --status live
  klaviyo-axi forms get FORM_ID --full
  klaviyo-axi forms report FORM_ID --timeframe last_90_days
  klaviyo-axi forms publish FORM_ID --confirm`;

const TRUNCATE_LIMIT = 400;

const FORM_STATUSES = ["live", "draft"] as const;
const FORM_TYPES = ["popup", "embed", "full_page", "flyout", "banner"] as const;
const STATISTICS = [
  "closed_form",
  "closed_form_uniques",
  "qualified_form",
  "qualified_form_uniques",
  "submit_rate",
  "submits",
  "submitted_form_step",
  "submitted_form_step_uniques",
  "viewed_form",
  "viewed_form_step",
  "viewed_form_step_uniques",
  "viewed_form_uniques",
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
const SERIES_INTERVALS = ["daily", "hourly", "monthly", "weekly"] as const;
const DEFAULT_STATISTICS = "viewed_form,submits,submit_rate";

function filterContains(field: string, value: string): string {
  return `contains(${field},${quoteFilterValue(value)})`;
}

const LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  "name-contains": { type: "string" },
  "name-exact": { type: "string" },
  status: { type: "string" },
  ids: { type: "string" },
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = { full: { type: "boolean" }, json: { type: "boolean" } };

const VERSIONS_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  type: { type: "string" },
  status: { type: "string" },
  json: { type: "boolean" },
};

const REPORT_FLAGS: Record<string, FlagDefinition> = {
  statistics: { type: "string" },
  timeframe: { type: "string" },
  json: { type: "boolean" },
};

const SERIES_FLAGS: Record<string, FlagDefinition> = {
  statistics: { type: "string" },
  timeframe: { type: "string" },
  interval: { type: "string" },
  json: { type: "boolean" },
};

const CREATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  definition: { type: "string" },
  "ab-test": { type: "boolean" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const UPDATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

const FORM_ID_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

export async function formsCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return formsList(rest, ctx);
    case "get":
      return formsGet(rest, ctx);
    case "versions":
      return formsVersions(rest, ctx);
    case "version":
      return formVersionDispatch(rest, ctx);
    case "report":
      return formsReport(rest, ctx);
    case "series":
      return formsSeries(rest, ctx);
    case "create":
      return formsCreate(rest, ctx);
    case "update":
      return formsUpdate(rest, ctx);
    case "delete":
      return formsDelete(rest, ctx);
    case "publish":
      return formsPublish(rest, ctx);
    case "unpublish":
      return formsUnpublish(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: FORMS_HELP };
    default:
      throw new AxiError(
        `unknown forms subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi forms --help` to see subcommands"],
      );
  }
}

async function formVersionDispatch(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "get":
      return formVersionGet(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: FORMS_HELP };
    default:
      throw new AxiError(
        `unknown forms version subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi forms version --help` to see subcommands"],
      );
  }
}

function parseStatistics(values: Record<string, unknown>, commandPath: string): string[] {
  const raw = typeof values["statistics"] === "string" ? (values["statistics"] as string) : DEFAULT_STATISTICS;
  const parts = splitCsv(raw);
  const invalid = parts.filter((part) => !(STATISTICS as readonly string[]).includes(part));
  if (parts.length === 0 || invalid.length > 0) {
    throw new AxiError(
      `--statistics must be from: ${STATISTICS.join(", ")} (got: ${invalid.join(", ") || "nothing"})`,
      "VALIDATION_ERROR",
    );
  }
  return parts;
}

async function formsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi forms list";
  const { values } = parseFlags(args, commandPath, LIST_FLAGS);
  const page = resolvePagination(values);
  const nameContains = requireString(values, "name-contains", commandPath);
  const nameExact = requireString(values, "name-exact", commandPath);
  const status = oneOf(values, "status", FORM_STATUSES);
  const ids = splitCsv(values["ids"] as string | undefined);
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const filter = mergeFilters(
    rawFilter,
    andFilters([
      nameContains !== undefined ? filterContains("name", nameContains) : undefined,
      nameExact !== undefined ? filterEquals("name", nameExact) : undefined,
      status !== undefined ? filterEquals("status", status) : undefined,
      filterAny("id", ids),
    ]),
  );
  const payload = await ctx.client.request("GET", "/api/forms", {
    query: { ...paginationQuery(page), filter, sort: requireString(values, "sort", commandPath) },
  });
  const rows = resourceRows(payload).map((row) => {
    const attrs = attributesOf(row);
    return compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      status: asString(attrs["status"]),
      updated: asString(attrs["updated_at"]),
    });
  });
  const out = listEnvelope("forms", rows, payload, page, "0 forms", [
    "Run `klaviyo-axi forms get <id>` for one form",
    "Run `klaviyo-axi forms versions <id>` for its versions",
  ]);
  return renderResult(out, json);
}

async function formsGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi forms get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const full = values["full"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/forms/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no form found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi forms list` to see forms",
    ]);
  }
  const attrs = attributesOf(row);
  const definition = attrs["definition"];
  const definitionJson = definition === undefined ? undefined : JSON.stringify(definition);
  const versionIds = relationshipIds(row, "form-versions");
  const out = compact({
    form: compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      status: asString(attrs["status"]),
      ab_test: attrs["ab_test"] === true ? true : undefined,
      created: asString(attrs["created_at"]),
      updated: asString(attrs["updated_at"]),
    }),
    definition:
      definitionJson === undefined
        ? undefined
        : full
          ? definitionJson
          : truncateText(definitionJson, TRUNCATE_LIMIT).value,
    version_ids: versionIds.length > 0 ? versionIds : undefined,
    help: [
      "Run `klaviyo-axi forms versions <id>` for version detail (embedded/full_page targeting)",
      "Run `klaviyo-axi forms report <id>` for analytics",
    ].filter((help) => help !== undefined),
  });
  return renderResult(out, json);
}

async function formsVersions(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi forms versions";
  const { values, positionals } = parseFlags(args, commandPath, VERSIONS_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const page = resolvePagination(values);
  const type = oneOf(values, "type", FORM_TYPES);
  const status = oneOf(values, "status", FORM_STATUSES);
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const filter = mergeFilters(
    rawFilter,
    andFilters([
      type !== undefined ? filterEquals("form_type", type) : undefined,
      status !== undefined ? filterEquals("status", status) : undefined,
    ]),
  );
  const payload = await ctx.client.request("GET", `/api/forms/${encodeURIComponent(id)}/form-versions`, {
    query: { ...paginationQuery(page), filter, sort: requireString(values, "sort", commandPath) },
  });
  const rows = resourceRows(payload).map((row) => {
    const attrs = attributesOf(row);
    return compact({
      id: asString(row["id"]),
      form_type: asString(attrs["form_type"]),
      name: asString(attrs["variation_name"]),
      status: asString(attrs["status"]),
      created: asString(attrs["created_at"]),
    });
  });
  const out = listEnvelope("versions", rows, payload, page, "0 versions for this form", [
    "Run `klaviyo-axi forms version get <id>` for one version",
  ]);
  return renderResult(out, json);
}

async function formVersionGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi forms version get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const full = values["full"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/form-versions/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no form version found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi forms versions <form-id>` to see versions",
    ]);
  }
  const attrs = attributesOf(row);
  const definition = attrs["definition"];
  const definitionJson = definition === undefined ? undefined : JSON.stringify(definition);
  const out = compact({
    version: compact({
      id: asString(row["id"]),
      form_type: asString(attrs["form_type"]),
      name: asString(attrs["variation_name"]),
      status: asString(attrs["status"]),
      created: asString(attrs["created_at"]),
      updated: asString(attrs["updated_at"]),
      definition:
        definitionJson === undefined
          ? undefined
          : full
            ? definitionJson
            : truncateText(definitionJson, TRUNCATE_LIMIT).value,
    }),
    help: [
      full ? undefined : "definition truncated - rerun with --full for complete content",
    ].filter((help): help is string => help !== undefined),
  });
  return renderResult(out, json);
}

/** Shared body construction for the read-only form report endpoints. */
function reportAttributes(
  formId: string,
  statistics: string[],
  timeframe: string,
  interval?: string,
): Record<string, unknown> {
  return compact({
    statistics,
    timeframe: { key: timeframe },
    interval,
    filter: filterEquals("form_id", formId),
  });
}

function reportResults(payload: Record<string, unknown> | null): unknown[] {
  const data = asRecord(payload?.["data"]);
  const attrs = attributesOf(data);
  return Array.isArray(attrs["results"]) ? (attrs["results"] as unknown[]) : [];
}

async function formsReport(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi forms report";
  const { values, positionals } = parseFlags(args, commandPath, REPORT_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const statistics = parseStatistics(values, commandPath);
  const timeframe = oneOf(values, "timeframe", TIMEFRAME_KEYS) ?? "last_30_days";
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  // Read-only analytics query (POST per the reporting API) - no --confirm needed.
  const payload = await ctx.client.request("POST", "/api/form-values-reports", {
    body: {
      data: { type: "form-values-report", attributes: reportAttributes(id, statistics, timeframe) },
    },
  });
  const results = reportResults(payload);
  const out: Record<string, unknown> = compact({
    form: id,
    timeframe,
    count: results.length,
  });
  out["results"] = results;
  if (results.length === 0) {
    out["result"] = "0 result rows (no form activity in this timeframe)";
  }
  out["help"] = [
    "Run `klaviyo-axi forms series <id> --timeframe last_90_days --interval weekly` for a time series",
  ];
  return renderResult(out, json);
}

async function formsSeries(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi forms series";
  const { values, positionals } = parseFlags(args, commandPath, SERIES_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const statistics = parseStatistics(values, commandPath);
  const timeframe = oneOf(values, "timeframe", TIMEFRAME_KEYS) ?? "last_30_days";
  const interval = oneOf(values, "interval", SERIES_INTERVALS) ?? "weekly";
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  // Read-only analytics query (POST per the reporting API) - no --confirm needed.
  const payload = await ctx.client.request("POST", "/api/form-series-reports", {
    body: {
      data: {
        type: "form-series-report",
        attributes: reportAttributes(id, statistics, timeframe, interval),
      },
    },
  });
  const results = reportResults(payload);
  const out: Record<string, unknown> = compact({
    form: id,
    timeframe,
    interval,
    count: results.length,
  });
  out["results"] = results;
  if (results.length === 0) {
    out["result"] = "0 result rows (no form activity in this timeframe)";
  }
  out["help"] = [
    "Run `klaviyo-axi forms report <id>` for aggregate values",
  ];
  return renderResult(out, json);
}

async function formsCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi forms create";
  const { values } = parseFlags(args, commandPath, CREATE_FLAGS);
  const name = requireString(values, "name", commandPath);
  if (name === undefined) {
    throw new AxiError("forms create requires --name", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  const definition = parseJsonObjectFlag(values, "definition");
  if (definition === undefined) {
    throw new AxiError(
      "forms create requires --definition <json> (the encoded form definition; new forms start as drafts)",
      "VALIDATION_ERROR",
    );
  }
  const abTest = values["ab-test"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `create draft form "${name}"`);

  const payload = await ctx.client.request("POST", "/api/forms", {
    body: {
      data: {
        type: "form",
        attributes: {
          name,
          status: "draft",
          ab_test: abTest,
          definition,
        },
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    name,
    status: "draft",
    help: [
      "Run `klaviyo-axi forms get <id>` to inspect it",
      "Run `klaviyo-axi forms publish <id> --confirm` when it is ready to go live",
    ],
  });
  return renderResult(out, json);
}

async function formsUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi forms update";
  const { values, positionals } = parseFlags(args, commandPath, UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (name === undefined) {
    throw new AxiError("forms update requires --name", "VALIDATION_ERROR");
  }
  requireConfirm(values, commandPath, `rename form ${id} to "${name}"`);

  const payload = await ctx.client.request("PATCH", `/api/forms/${encodeURIComponent(id)}`, {
    body: { data: { type: "form", id, attributes: { name } } },
  });
  const row = asRecord(payload?.["data"]);
  const out = compact({
    updated: id,
    name: asString(attributesOf(row)["name"]) ?? name,
    help: ["Run `klaviyo-axi forms get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function formsDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi forms delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete form ${id}`);

  await ctx.client.request("DELETE", `/api/forms/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi forms list` to verify"],
  });
  return renderResult(out, json);
}

async function formsPublish(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi forms publish";
  const { values, positionals } = parseFlags(args, commandPath, FORM_ID_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(
    values,
    commandPath,
    `publish form ${id}: makes it LIVE on your connected site immediately, where real visitors will see it`,
  );

  const payload = await ctx.client.request("POST", "/api/form-publish-jobs", {
    body: {
      data: { type: "form-publish-job", relationships: { form: { data: { type: "form", id } } } },
    },
  });
  const row = resourceRow(payload);
  const attrs = attributesOf(row);
  const out = compact({
    published: id,
    job: compact({
      id: asString(row?.["id"]),
      status: asString(attrs["status"]),
    }),
    help: [
      "Run `klaviyo-axi forms get <id>` to verify it is live",
      "Run `klaviyo-axi forms unpublish <id> --confirm` to take it down",
    ],
  });
  return renderResult(out, json);
}

async function formsUnpublish(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi forms unpublish";
  const { values, positionals } = parseFlags(args, commandPath, FORM_ID_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(
    values,
    commandPath,
    `unpublish form ${id}: takes it off your live site immediately (visitors stop seeing it)`,
  );

  const payload = await ctx.client.request("POST", "/api/form-unpublish-jobs", {
    body: {
      data: { type: "form-unpublish-job", relationships: { form: { data: { type: "form", id } } } },
    },
  });
  const row = resourceRow(payload);
  const attrs = attributesOf(row);
  const out = compact({
    unpublished: id,
    job: compact({
      id: asString(row?.["id"]),
      status: asString(attrs["status"]),
    }),
    help: ["Run `klaviyo-axi forms get <id>` to verify it is a draft again"],
  });
  return renderResult(out, json);
}
