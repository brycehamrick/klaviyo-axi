import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  parseFlags,
  parseJsonObjectFlag,
  parseJsonArrayFlag,
  requireConfirm,
  requirePositional,
  requireString,
  type FlagDefinition,
} from "../lib/args.js";
import { asRecord, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import { snippet } from "../lib/truncate.js";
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

export const DATA_SOURCES_HELP = `klaviyo-axi data-sources - Klaviyo Data Platform data sources and record ingestion

subcommands (read):
  data-sources list            browse data sources (namespace filter)
  data-sources get <id>        one data source: title, visibility, namespace

subcommands (write, require --confirm):
  data-sources create --name <n> [--description <d>]   new data source
  data-sources delete <id>                             delete a data source
  data-sources record create --source-id <id> --payload <json>
                                     enqueue one record for ingestion
                                     (--payload is the record body, e.g.
                                     '{"object_record":{...}}')
  data-sources records bulk-create --source-id <id> --payload <json-array>
                                     enqueue up to 500 records at once

common list flags:
${CURSOR_PAGINATION_HELP}
  --filter <expr>      raw Klaviyo filter, e.g. 'equals(namespace,"custom-objects")'
  --fields <a,b,c>     sparse fieldset for data-source

notes:
  record ingestion runs as an async job; watch failures with
  \`objects type logs <object-type-id>\`.
  --name on \`create\` maps to the API's \`title\` attribute.

examples:
  klaviyo-axi data-sources list --limit 20
  klaviyo-axi data-sources create --name "Smoke Test Source" --confirm
  klaviyo-axi data-sources record create --source-id 01ABC \\
    --payload '{"object_record":{"sku":"SAMPLE-1"}}' --confirm`;

const LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  namespace: { type: "string" },
  filter: { type: "string" },
  fields: { type: "string" },
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" } };

const CREATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  description: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

const RECORD_CREATE_FLAGS: Record<string, FlagDefinition> = {
  "source-id": { type: "string" },
  payload: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const VERBS = "list, get, create, delete, record create, records bulk-create";

export async function dataSourcesCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return dataSourcesList(rest, ctx);
    case "get":
      return dataSourcesGet(rest, ctx);
    case "create":
      return dataSourcesCreate(rest, ctx);
    case "delete":
      return dataSourcesDelete(rest, ctx);
    case "record": {
      const verb = rest[0];
      const verbArgs = rest.slice(1);
      if (verb === "create") return recordCreate(verbArgs, ctx);
      throw new AxiError(
        `unknown data-sources record subcommand: ${verb} (valid: record create)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi data-sources --help` to see subcommands"],
      );
    }
    case "records": {
      const verb = rest[0];
      const verbArgs = rest.slice(1);
      if (verb === "bulk-create") return recordsBulkCreate(verbArgs, ctx);
      throw new AxiError(
        `unknown data-sources records subcommand: ${verb} (valid: records bulk-create)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi data-sources --help` to see subcommands"],
      );
    }
    case undefined:
    case "--help":
    case "help":
      return { help_text: DATA_SOURCES_HELP };
    default:
      throw new AxiError(`unknown data-sources subcommand: ${sub} (valid: ${VERBS})`, "VALIDATION_ERROR", [
        "Run `klaviyo-axi data-sources --help` to see subcommands",
      ]);
  }
}

function sourceRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    title: snippet(asString(attrs["title"]), 48),
    namespace: asString(attrs["namespace"]),
    visibility: asString(attrs["visibility"]),
  });
}

async function dataSourcesList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi data-sources list";
  const { values } = parseFlags(args, commandPath, LIST_FLAGS);
  const page = resolvePagination(values);
  const namespace = requireString(values, "namespace", commandPath);
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const filter = mergeFilters(rawFilter, namespace !== undefined ? filterEquals("namespace", namespace) : undefined);
  const payload = await ctx.client.request("GET", "/api/data-sources", {
    query: { ...paginationQuery(page), filter, fields: requireString(values, "fields", commandPath) },
  });
  const rows = resourceRows(payload).map(sourceRow);
  const out = listEnvelope("data_sources", rows, payload, page, "0 data sources", [
    "Run `klaviyo-axi data-sources get <id>` for one data source",
    "Run `klaviyo-axi data-sources create --name \"...\" --confirm` to add one",
  ]);
  return renderResult(out, json);
}

async function dataSourcesGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi data-sources get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/data-sources/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no data source found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi data-sources list` to see data sources",
    ]);
  }
  const attrs = attributesOf(row);
  const out = compact({
    data_source: compact({
      id: asString(row["id"]),
      title: asString(attrs["title"]),
      description: asString(attrs["description"]),
      namespace: asString(attrs["namespace"]),
      visibility: asString(attrs["visibility"]),
    }),
    help: [
      "Run `klaviyo-axi data-sources record create --source-id <id> --payload <json> --confirm` to ingest a record",
    ],
  });
  return renderResult(out, json);
}

async function dataSourcesCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi data-sources create";
  const { values } = parseFlags(args, commandPath, CREATE_FLAGS);
  const name = requireString(values, "name", commandPath) ?? "";
  if (name === "") {
    throw new AxiError("data-sources create requires --name (the data source title)", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  const description = requireString(values, "description", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `create data source "${name}"`);

  const payload = await ctx.client.request("POST", "/api/data-sources", {
    body: {
      data: {
        type: "data-source",
        attributes: compact({ title: name, description }),
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    title: asString(attributesOf(row)["title"]) ?? name,
    help: [
      "Run `klaviyo-axi data-sources get <id>` to verify",
      "Ingest records with `data-sources record create --source-id <id> ... --confirm`",
    ],
  });
  return renderResult(out, json);
}

async function dataSourcesDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi data-sources delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete data source ${id}`);

  await ctx.client.request("DELETE", `/api/data-sources/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi data-sources list` to verify"],
  });
  return renderResult(out, json);
}

async function recordCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi data-sources record create";
  const { values } = parseFlags(args, commandPath, RECORD_CREATE_FLAGS);
  const sourceId = requireString(values, "source-id", commandPath);
  const payloadJson = parseJsonObjectFlag(values, "payload");
  if (sourceId === undefined || payloadJson === undefined) {
    throw new AxiError(
      "data-sources record create requires --source-id <id> and --payload <json> (the record body object)",
      "VALIDATION_ERROR",
      [`Example: --payload '{"object_record":{"sku":"SAMPLE-1"}}'`],
    );
  }
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `enqueue a data-source record into source ${sourceId}`);

  // Klaviyo answers 204 (empty body): the job was accepted, not completed.
  await ctx.client.request("POST", "/api/data-source-record-create-jobs", {
    body: {
      data: {
        type: "data-source-record-create-job",
        attributes: {
          "data-source-record": {
            data: {
              type: "data-source-record",
              attributes: { record: payloadJson },
            },
          },
        },
        relationships: {
          "data-source": { data: { type: "data-source", id: sourceId } },
        },
      },
    },
  });
  const out = compact({
    queued: `record ingestion job for data source ${sourceId}`,
    help: [
      "Ingestion is asynchronous; check failures with `objects type logs <object-type-id>`",
    ],
  });
  return renderResult(out, json);
}

async function recordsBulkCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi data-sources records bulk-create";
  const { values } = parseFlags(args, commandPath, RECORD_CREATE_FLAGS);
  const sourceId = requireString(values, "source-id", commandPath);
  const payloadJson = parseJsonArrayFlag(values, "payload");
  if (sourceId === undefined || payloadJson === undefined || payloadJson.length === 0) {
    throw new AxiError(
      "data-sources records bulk-create requires --source-id <id> and --payload <json-array> (record bodies)",
      "VALIDATION_ERROR",
      [`Example: --payload '[{"object_record":{"sku":"SAMPLE-1"}}]'`],
    );
  }
  const records = payloadJson.map((entry) => {
    if (!asRecord(entry)) {
      throw new AxiError("--payload entries must be JSON objects (record bodies)", "VALIDATION_ERROR");
    }
    return { type: "data-source-record", attributes: { record: entry } };
  });
  if (records.length > 500) {
    throw new AxiError(
      `Klaviyo accepts at most 500 records per bulk job (got ${records.length})`,
      "VALIDATION_ERROR",
      ["Split the payload across multiple runs"],
    );
  }
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(
    values,
    commandPath,
    `enqueue ${records.length} record${records.length > 1 ? "s" : ""} into data source ${sourceId}`,
  );

  await ctx.client.request("POST", "/api/data-source-record-bulk-create-jobs", {
    body: {
      data: {
        type: "data-source-record-bulk-create-job",
        attributes: {
          "data-source-records": { data: records },
        },
        relationships: {
          "data-source": { data: { type: "data-source", id: sourceId } },
        },
      },
    },
  });
  const out = compact({
    queued: `bulk ingestion of ${records.length} record${records.length > 1 ? "s" : ""} into data source ${sourceId}`,
    help: [
      "Ingestion is asynchronous; check failures with `objects type logs <object-type-id>`",
    ],
  });
  return renderResult(out, json);
}
