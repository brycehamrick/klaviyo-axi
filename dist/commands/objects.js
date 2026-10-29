import { AxiError } from "axi-sdk-js";
import { renderResult } from "../lib/output.js";
import { forbidExtraPositionals, oneOf, parseFlags, parseJsonObjectFlag, parseJsonFlag, requireConfirm, requirePositional, requireString, } from "../lib/args.js";
import { asRecord, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import { snippet, truncateText } from "../lib/truncate.js";
import { attributesOf, CURSOR_PAGINATION_HELP, filterEquals, listEnvelope, mergeFilters, paginationQuery, PAGINATION_FLAGS, relationshipIds, resolvePagination, resourceRow, resourceRows, } from "../lib/jsonapi.js";
export const OBJECTS_HELP = `klaviyo-axi objects - Klaviyo Data Platform custom objects (types, schemas, records)

subcommands (read):
  objects types                     list object types (title/status filters)
  objects type get <id>             one object type: title, status, namespace
  objects type schema <id>          current (active) schema definition
  objects type draft-schema <id>    draft schema, if one exists
  objects type schema-versions <id> published schema versions
  objects type records <id>         records under a type (cursors)
  objects type logs <id>            ingestion logs (validation errors)
  objects record get <id>           one record (id is <type-id>:::<record-id>)
  objects schema get <id>           one schema by ULID

subcommands (write, require --confirm):
  objects type create --name <n>              new object type (--description)
  objects type delete <id>                    delete type + schemas + records
  objects schema update <id> --schema <json>  PATCH schema attributes
                                              ({"status":"active"} to activate)
  objects schema relationship add <id> --target-schema-id <id> --name <n>
                                              relate two schemas
  objects schema relationship set <id> --target-schema-id <id> \
      --relationship-id <rid>                 rename/re-describe a relationship
  objects schema relationship remove <id> --target-schema-id <id> \
      --relationship-id <rid>                 remove a relationship
  objects record bulk-delete --payload <json> delete records (JSON id array)

common flags:
${CURSOR_PAGINATION_HELP}
  --full                skip truncation on schema/record bodies

notes:
  object records are addressed by compound id <object-type-id>:::<record-id>;
  pass it whole to \`objects record get\`.
  --name on \`type create\` maps to the API's \`title\` attribute.

also available via the \`api\` escape hatch:
  api post api/object-schemas                                  (create a schema)
  api post api/object-schemas/<id>/relationships/profile-object-schemas
  api get api/object-schemas/<id>/source-mapping               (source mappings)
  api get api/object-types/<id>/relationships/current-schema   (relationship ids)

examples:
  klaviyo-axi objects types --namespace custom-objects
  klaviyo-axi objects type records 01ABC --limit 50
  klaviyo-axi objects record get '01ABC:::sub-001'
  klaviyo-axi objects schema update 01DEF --schema '{"status":"active"}' --confirm
  klaviyo-axi objects record bulk-delete --payload '["01ABC:::sub-001"]' --confirm`;
const TYPES_FLAGS = {
    namespace: { type: "string" },
    filter: { type: "string" },
    fields: { type: "string" },
    include: { type: "string" },
    json: { type: "boolean" },
};
const GET_FLAGS = { json: { type: "boolean" } };
const SCHEMA_GET_FLAGS = { full: { type: "boolean" }, json: { type: "boolean" } };
const RECORDS_FLAGS = { ...PAGINATION_FLAGS, json: { type: "boolean" } };
const LOGS_FLAGS = { cursor: { type: "string" }, filter: { type: "string" }, json: { type: "boolean" } };
const TYPE_CREATE_FLAGS = {
    name: { type: "string" },
    description: { type: "string" },
    confirm: { type: "boolean" },
    json: { type: "boolean" },
};
const DELETE_FLAGS = { confirm: { type: "boolean" }, json: { type: "boolean" } };
const SCHEMA_UPDATE_FLAGS = {
    schema: { type: "string" },
    title: { type: "string" },
    status: { type: "string" },
    confirm: { type: "boolean" },
    json: { type: "boolean" },
};
const RELATIONSHIP_ADD_FLAGS = {
    "target-schema-id": { type: "string" },
    name: { type: "string" },
    description: { type: "string" },
    confirm: { type: "boolean" },
    json: { type: "boolean" },
};
const RELATIONSHIP_SET_FLAGS = {
    "target-schema-id": { type: "string" },
    "relationship-id": { type: "string" },
    name: { type: "string" },
    description: { type: "string" },
    confirm: { type: "boolean" },
    json: { type: "boolean" },
};
const RELATIONSHIP_REMOVE_FLAGS = {
    "target-schema-id": { type: "string" },
    "relationship-id": { type: "string" },
    confirm: { type: "boolean" },
    json: { type: "boolean" },
};
const BULK_DELETE_FLAGS = {
    payload: { type: "string" },
    confirm: { type: "boolean" },
    json: { type: "boolean" },
};
const TYPE_VERBS = "get, schema, draft-schema, schema-versions, records, logs, create, delete";
const RECORD_VERBS = "get, bulk-delete";
const SCHEMA_VERBS = "get, update, relationship";
const VERBS = `types, type <${TYPE_VERBS}>, record <${RECORD_VERBS}>, schema <${SCHEMA_VERBS}>`;
export async function objectsCommand(args, ctx) {
    const sub = args[0];
    const rest = args.slice(1);
    switch (sub) {
        case "types":
            return typesList(rest, ctx);
        case "type": {
            const verb = rest[0];
            const verbArgs = rest.slice(1);
            switch (verb) {
                case "get":
                    return typeGet(verbArgs, ctx);
                case "schema":
                    return typeSchema(verbArgs, ctx, "current");
                case "draft-schema":
                    return typeSchema(verbArgs, ctx, "draft");
                case "schema-versions":
                    return typeSchemaVersions(verbArgs, ctx);
                case "records":
                    return typeRecords(verbArgs, ctx);
                case "logs":
                    return typeLogs(verbArgs, ctx);
                case "create":
                    return typeCreate(verbArgs, ctx);
                case "delete":
                    return typeDelete(verbArgs, ctx);
                case undefined:
                case "--help":
                case "help":
                    return { help_text: OBJECTS_HELP };
                default:
                    throw new AxiError(`unknown objects type subcommand: ${verb} (valid: ${TYPE_VERBS})`, "VALIDATION_ERROR", ["Run `klaviyo-axi objects --help` to see subcommands"]);
            }
        }
        case "record": {
            const verb = rest[0];
            const verbArgs = rest.slice(1);
            switch (verb) {
                case "get":
                    return recordGet(verbArgs, ctx);
                case "bulk-delete":
                    return recordBulkDelete(verbArgs, ctx);
                case undefined:
                case "--help":
                case "help":
                    return { help_text: OBJECTS_HELP };
                default:
                    throw new AxiError(`unknown objects record subcommand: ${verb} (valid: ${RECORD_VERBS})`, "VALIDATION_ERROR", ["Run `klaviyo-axi objects --help` to see subcommands"]);
            }
        }
        case "schema": {
            const verb = rest[0];
            const verbArgs = rest.slice(1);
            switch (verb) {
                case "get":
                    return schemaGet(verbArgs, ctx);
                case "update":
                    return schemaUpdate(verbArgs, ctx);
                case "relationship": {
                    const action = verbArgs[0];
                    const actionArgs = verbArgs.slice(1);
                    switch (action) {
                        case "add":
                            return schemaRelationshipAdd(actionArgs, ctx);
                        case "set":
                            return schemaRelationshipSet(actionArgs, ctx);
                        case "remove":
                            return schemaRelationshipRemove(actionArgs, ctx);
                        case undefined:
                        case "--help":
                        case "help":
                            return { help_text: OBJECTS_HELP };
                        default:
                            throw new AxiError(`unknown objects schema relationship action: ${action} (valid: add, set, remove)`, "VALIDATION_ERROR", ["Run `klaviyo-axi objects --help` to see subcommands"]);
                    }
                }
                case undefined:
                case "--help":
                case "help":
                    return { help_text: OBJECTS_HELP };
                default:
                    throw new AxiError(`unknown objects schema subcommand: ${verb} (valid: ${SCHEMA_VERBS})`, "VALIDATION_ERROR", ["Run `klaviyo-axi objects --help` to see subcommands"]);
            }
        }
        case undefined:
        case "--help":
        case "help":
            return { help_text: OBJECTS_HELP };
        default:
            throw new AxiError(`unknown objects subcommand: ${sub} (valid: ${VERBS})`, "VALIDATION_ERROR", [
                "Run `klaviyo-axi objects --help` to see subcommands",
            ]);
    }
}
// ---------------------------------------------------------------------------
// reads
// ---------------------------------------------------------------------------
function typeRow(row) {
    const attrs = attributesOf(row);
    return compact({
        id: asString(row["id"]),
        title: snippet(asString(attrs["title"]), 48),
        status: asString(attrs["status"]),
        updated: asString(attrs["updated_at"]),
    });
}
async function typesList(args, ctx) {
    const commandPath = "klaviyo-axi objects types";
    const { values } = parseFlags(args, commandPath, TYPES_FLAGS);
    const namespace = requireString(values, "namespace", commandPath);
    const rawFilter = requireString(values, "filter", commandPath);
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    // Klaviyo does not paginate GET /api/object-types; the full set returns.
    const filter = mergeFilters(rawFilter, namespace !== undefined ? filterEquals("namespace", namespace) : undefined);
    const payload = await ctx.client.request("GET", "/api/object-types", {
        query: { filter, fields: requireString(values, "fields", commandPath), include: requireString(values, "include", commandPath) },
    });
    const rows = resourceRows(payload).map(typeRow);
    const page = { pageSize: 100 };
    const out = listEnvelope("types", rows, payload, page, "0 object types", [
        "Run `klaviyo-axi objects type get <id>` for one object type",
        "Run `klaviyo-axi objects type schema <id>` to inspect its schema",
    ]);
    return renderResult(out, json);
}
async function typeGet(args, ctx) {
    const commandPath = "klaviyo-axi objects type get";
    const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
    const id = requirePositional(positionals, 0, "id", commandPath);
    forbidExtraPositionals(positionals, 1, commandPath);
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    const payload = await ctx.client.request("GET", `/api/object-types/${encodeURIComponent(id)}`);
    const row = resourceRow(payload);
    if (row === undefined) {
        throw new AxiError(`no object type found with id ${id}`, "NOT_FOUND", [
            "Run `klaviyo-axi objects types` to see object types",
        ]);
    }
    const attrs = attributesOf(row);
    const out = compact({
        type: compact({
            id: asString(row["id"]),
            title: asString(attrs["title"]),
            description: asString(attrs["description"]),
            status: asString(attrs["status"]),
            namespace: asString(attrs["namespace"]),
            created: asString(attrs["created_at"]),
            updated: asString(attrs["updated_at"]),
        }),
        help: [
            "Run `klaviyo-axi objects type schema <id>` for its schema",
            "Run `klaviyo-axi objects type records <id>` to browse records",
        ],
    });
    return renderResult(out, json);
}
function schemaOutput(row, full) {
    if (row === undefined)
        return undefined;
    const attrs = attributesOf(row);
    const properties = attrs["properties"];
    return compact({
        id: asString(row["id"]),
        title: asString(attrs["title"]),
        description: asString(attrs["description"]),
        status: asString(attrs["status"]),
        required: attrs["required"],
        published_at: asString(attrs["published_at"]),
        properties: full
            ? properties
            : truncateText(JSON.stringify(properties ?? [], null, 2), 600).value,
    });
}
async function typeSchema(args, ctx, which) {
    const commandPath = `klaviyo-axi objects type ${which === "current" ? "schema" : "draft-schema"}`;
    const { values, positionals } = parseFlags(args, commandPath, SCHEMA_GET_FLAGS);
    const id = requirePositional(positionals, 0, "id", commandPath);
    forbidExtraPositionals(positionals, 1, commandPath);
    const full = values["full"] === true;
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    const tail = which === "current" ? "current-schema" : "draft-schema";
    const payload = await ctx.client.request("GET", `/api/object-types/${encodeURIComponent(id)}/${tail}`);
    const row = resourceRow(payload);
    if (row === undefined) {
        const out = compact({
            result: which === "draft" ? `no draft schema for object type ${id} — only the current schema exists` : `no current schema for object type ${id}`,
            help: ["Run `klaviyo-axi objects type schema-versions <id>` to see published versions"],
        });
        return renderResult(out, json);
    }
    const out = compact({
        schema: schemaOutput(row, full),
        help: [
            "Run `klaviyo-axi objects type records <id>` to browse records under the type",
            "Rerun with --full for the complete schema definition",
        ],
    });
    return renderResult(out, json);
}
async function typeSchemaVersions(args, ctx) {
    const commandPath = "klaviyo-axi objects type schema-versions";
    const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
    const id = requirePositional(positionals, 0, "id", commandPath);
    forbidExtraPositionals(positionals, 1, commandPath);
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    const payload = await ctx.client.request("GET", `/api/object-types/${encodeURIComponent(id)}/schema-versions`);
    const rows = resourceRows(payload).map((row) => {
        const attrs = attributesOf(row);
        return compact({
            id: asString(row["id"]),
            status: asString(attrs["status"]),
            published: asString(attrs["published_at"]),
        });
    });
    const page = { pageSize: 100 };
    const out = listEnvelope("versions", rows, payload, page, "0 schema versions for this object type", [
        "Run `klaviyo-axi objects schema get <id>` for one version's definition",
    ]);
    return renderResult(out, json);
}
/** First few record body fields, stringified + truncated for list rows. */
function recordRow(row) {
    const props = asRecord(attributesOf(row)["record_properties"]) ?? {};
    const entries = Object.entries(props).slice(0, 3);
    const preview = {};
    for (const [key, value] of entries) {
        preview[key] = typeof value === "string" ? snippet(value, 40) : snippet(JSON.stringify(value), 40);
    }
    const extra = Object.keys(props).length - entries.length;
    return compact({
        id: asString(row["id"]),
        ...preview,
        more_fields: extra > 0 ? `${extra}+ more fields` : undefined,
    });
}
async function typeRecords(args, ctx) {
    const commandPath = "klaviyo-axi objects type records";
    const { values, positionals } = parseFlags(args, commandPath, RECORDS_FLAGS);
    const id = requirePositional(positionals, 0, "id", commandPath);
    forbidExtraPositionals(positionals, 1, commandPath);
    const page = resolvePagination(values);
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    const payload = await ctx.client.request("GET", `/api/object-types/${encodeURIComponent(id)}/object-records`, {
        query: { ...paginationQuery(page) },
    });
    const rows = resourceRows(payload).map(recordRow);
    const out = listEnvelope("records", rows, payload, page, "0 records for this object type", [
        "Run `klaviyo-axi objects record get <id>` for one record's full body",
        "Record ids are <type-id>:::<record-id>",
    ]);
    return renderResult(out, json);
}
async function typeLogs(args, ctx) {
    const commandPath = "klaviyo-axi objects type logs";
    const { values, positionals } = parseFlags(args, commandPath, LOGS_FLAGS);
    const id = requirePositional(positionals, 0, "id", commandPath);
    forbidExtraPositionals(positionals, 1, commandPath);
    const cursor = requireString(values, "cursor", commandPath);
    const filter = requireString(values, "filter", commandPath);
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    // This endpoint pages with page[cursor] only (no page[size] in the spec).
    const payload = await ctx.client.request("GET", `/api/object-types/${encodeURIComponent(id)}/object-ingestion-logs`, {
        query: { "page[cursor]": cursor, filter },
    });
    const rows = resourceRows(payload).map((row) => {
        const attrs = attributesOf(row);
        return compact({
            id: asString(row["id"]),
            status: asString(attrs["status"]),
            summary: snippet(asString(attrs["summary"]), 80),
            when: asString(attrs["timestamp"]),
        });
    });
    const page = { pageSize: 100 };
    const out = listEnvelope("logs", rows, payload, page, "0 ingestion logs for this object type", [
        "Logs are validation errors from record ingestion; status is error|warning|info",
    ]);
    return renderResult(out, json);
}
async function recordGet(args, ctx) {
    const commandPath = "klaviyo-axi objects record get";
    const { values, positionals } = parseFlags(args, commandPath, SCHEMA_GET_FLAGS);
    const id = requirePositional(positionals, 0, "id", commandPath);
    forbidExtraPositionals(positionals, 1, commandPath);
    const full = values["full"] === true;
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    const payload = await ctx.client.request("GET", `/api/object-records/${encodeURIComponent(id)}`);
    const row = resourceRow(payload);
    if (row === undefined) {
        throw new AxiError(`no object record found with id ${id}`, "NOT_FOUND", [
            "Run `klaviyo-axi objects type records <type-id>` to browse records",
        ]);
    }
    const props = asRecord(attributesOf(row)["record_properties"]) ?? {};
    const out = compact({
        record: compact({
            id: asString(row["id"]),
            properties: full ? props : truncateText(JSON.stringify(props, null, 2), 600).value,
        }),
        help: ["Rerun with --full for the complete record body"],
    });
    return renderResult(out, json);
}
async function schemaGet(args, ctx) {
    const commandPath = "klaviyo-axi objects schema get";
    const { values, positionals } = parseFlags(args, commandPath, SCHEMA_GET_FLAGS);
    const id = requirePositional(positionals, 0, "id", commandPath);
    forbidExtraPositionals(positionals, 1, commandPath);
    const full = values["full"] === true;
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    const payload = await ctx.client.request("GET", `/api/object-schemas/${encodeURIComponent(id)}`);
    const row = resourceRow(payload);
    if (row === undefined) {
        throw new AxiError(`no object schema found with id ${id}`, "NOT_FOUND", [
            "Run `klaviyo-axi objects type schema-versions <type-id>` to find schema ids",
        ]);
    }
    const out = compact({
        schema: schemaOutput(row, full),
        related_schema_ids: relationshipIds(row, "object-schemas"),
        help: [
            "Run `klaviyo-axi objects schema update <id> --schema <json> --confirm` to change it",
            "Rerun with --full for the complete schema definition",
        ],
    });
    return renderResult(out, json);
}
// ---------------------------------------------------------------------------
// writes (--confirm gated, validated before any network call)
// ---------------------------------------------------------------------------
async function typeCreate(args, ctx) {
    const commandPath = "klaviyo-axi objects type create";
    const { values } = parseFlags(args, commandPath, TYPE_CREATE_FLAGS);
    const name = requireString(values, "name", commandPath) ?? "";
    if (name === "") {
        throw new AxiError("objects type create requires --name (the object type title)", "VALIDATION_ERROR", [
            `Run \`${commandPath} --help\` for usage`,
        ]);
    }
    const description = requireString(values, "description", commandPath);
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    requireConfirm(values, commandPath, `create object type "${name}"`);
    const payload = await ctx.client.request("POST", "/api/object-types", {
        body: {
            data: {
                type: "object-type",
                attributes: compact({ title: name, description }),
            },
        },
    });
    const row = resourceRow(payload);
    const out = compact({
        created: asString(row?.["id"]) ?? "ok",
        title: asString(attributesOf(row)["title"]) ?? name,
        help: [
            "Give it a schema next: `api post api/object-schemas` (see objects --help)",
            "Run `klaviyo-axi objects type get <id>` to verify",
        ],
    });
    return renderResult(out, json);
}
async function typeDelete(args, ctx) {
    const commandPath = "klaviyo-axi objects type delete";
    const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
    const id = requirePositional(positionals, 0, "id", commandPath);
    forbidExtraPositionals(positionals, 1, commandPath);
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    requireConfirm(values, commandPath, `permanently delete object type ${id} INCLUDING all of its schema versions and every object record under it (irreversible)`);
    await ctx.client.request("DELETE", `/api/object-types/${encodeURIComponent(id)}`);
    const out = compact({
        deleted: id,
        help: ["Run `klaviyo-axi objects types` to verify"],
    });
    return renderResult(out, json);
}
async function schemaUpdate(args, ctx) {
    const commandPath = "klaviyo-axi objects schema update";
    const { values, positionals } = parseFlags(args, commandPath, SCHEMA_UPDATE_FLAGS);
    const id = requirePositional(positionals, 0, "id", commandPath);
    forbidExtraPositionals(positionals, 1, commandPath);
    const schemaJson = parseJsonObjectFlag(values, "schema");
    if (schemaJson === undefined) {
        throw new AxiError("objects schema update requires --schema <json> (schema attributes object)", "VALIDATION_ERROR", [
            `Example: --schema '{"status":"active"}' to activate a schema`,
            `Run \`${commandPath} --help\` for usage`,
        ]);
    }
    const title = requireString(values, "title", commandPath);
    const status = oneOf(values, "status", ["active", "draft"]);
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    const attributes = { ...schemaJson };
    if (title !== undefined)
        attributes["title"] = title;
    if (status !== undefined)
        attributes["status"] = status;
    requireConfirm(values, commandPath, `update object schema ${id} (fields: ${Object.keys(attributes).join(", ")})`);
    const payload = await ctx.client.request("PATCH", `/api/object-schemas/${encodeURIComponent(id)}`, {
        body: { data: { type: "object-schema", id, attributes } },
    });
    const row = resourceRow(payload);
    const out = compact({
        updated: id,
        status: asString(attributesOf(row)["status"]) ?? status ?? schemaJson["status"],
        help: [
            "Run `klaviyo-axi objects schema get <id>` to verify",
            'Activating is asynchronous: reads may show status "publishing" until it lands',
        ],
    });
    return renderResult(out, json);
}
async function schemaRelationshipAdd(args, ctx) {
    const commandPath = "klaviyo-axi objects schema relationship add";
    const { values, positionals } = parseFlags(args, commandPath, RELATIONSHIP_ADD_FLAGS);
    const id = requirePositional(positionals, 0, "schema-id", commandPath);
    forbidExtraPositionals(positionals, 1, commandPath);
    const targetId = requireString(values, "target-schema-id", commandPath);
    const name = requireString(values, "name", commandPath);
    const description = requireString(values, "description", commandPath);
    if (targetId === undefined || name === undefined) {
        throw new AxiError("objects schema relationship add requires --target-schema-id <id> and --name <relationship-name>", "VALIDATION_ERROR", [`Run \`${commandPath} --help\` for usage`]);
    }
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    requireConfirm(values, commandPath, `add a relationship named "${name}" from schema ${id} to schema ${targetId}`);
    await ctx.client.request("POST", `/api/object-schemas/${encodeURIComponent(id)}/relationships/object-schemas`, {
        body: {
            data: [
                {
                    type: "object-schema",
                    id: targetId,
                    meta: compact({ name, description }),
                },
            ],
        },
    });
    const out = compact({
        added: `relationship "${name}" from schema ${id} to schema ${targetId}`,
        help: ["Run `klaviyo-axi objects schema get <id>` to see related schema ids"],
    });
    return renderResult(out, json);
}
async function schemaRelationshipSet(args, ctx) {
    const commandPath = "klaviyo-axi objects schema relationship set";
    const { values, positionals } = parseFlags(args, commandPath, RELATIONSHIP_SET_FLAGS);
    const id = requirePositional(positionals, 0, "schema-id", commandPath);
    forbidExtraPositionals(positionals, 1, commandPath);
    const targetId = requireString(values, "target-schema-id", commandPath);
    const relationshipId = requireString(values, "relationship-id", commandPath);
    const name = requireString(values, "name", commandPath);
    const description = requireString(values, "description", commandPath);
    if (targetId === undefined || relationshipId === undefined) {
        throw new AxiError("objects schema relationship set requires --target-schema-id <id> and --relationship-id <rid>", "VALIDATION_ERROR", [`Run \`${commandPath} --help\` for usage`]);
    }
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    requireConfirm(values, commandPath, `update relationship ${relationshipId} (schema ${id} -> schema ${targetId})`);
    await ctx.client.request("PATCH", `/api/object-schemas/${encodeURIComponent(id)}/relationships/object-schemas`, {
        body: {
            data: {
                type: "object-schema",
                id: targetId,
                meta: compact({ relationship_id: relationshipId, name, description }),
            },
        },
    });
    const out = compact({
        updated: `relationship ${relationshipId} (schema ${id} -> schema ${targetId})`,
        help: ["Run `klaviyo-axi objects schema get <id>` to verify"],
    });
    return renderResult(out, json);
}
async function schemaRelationshipRemove(args, ctx) {
    const commandPath = "klaviyo-axi objects schema relationship remove";
    const { values, positionals } = parseFlags(args, commandPath, RELATIONSHIP_REMOVE_FLAGS);
    const id = requirePositional(positionals, 0, "schema-id", commandPath);
    forbidExtraPositionals(positionals, 1, commandPath);
    const targetId = requireString(values, "target-schema-id", commandPath);
    const relationshipId = requireString(values, "relationship-id", commandPath);
    if (targetId === undefined || relationshipId === undefined) {
        throw new AxiError("objects schema relationship remove requires --target-schema-id <id> and --relationship-id <rid>", "VALIDATION_ERROR", [`Run \`${commandPath} --help\` for usage`]);
    }
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    requireConfirm(values, commandPath, `remove relationship ${relationshipId} between schema ${id} and schema ${targetId}`);
    await ctx.client.request("DELETE", `/api/object-schemas/${encodeURIComponent(id)}/relationships/object-schemas`, {
        body: {
            data: [
                {
                    type: "object-schema",
                    id: targetId,
                    meta: { relationship_id: relationshipId },
                },
            ],
        },
    });
    const out = compact({
        removed: `relationship ${relationshipId} between schema ${id} and schema ${targetId}`,
        help: ["Run `klaviyo-axi objects schema get <id>` to verify"],
    });
    return renderResult(out, json);
}
async function recordBulkDelete(args, ctx) {
    const commandPath = "klaviyo-axi objects record bulk-delete";
    const { values } = parseFlags(args, commandPath, BULK_DELETE_FLAGS);
    const parsed = parseJsonFlag(values, "payload");
    if (parsed === undefined || !Array.isArray(parsed)) {
        throw new AxiError("objects record bulk-delete requires --payload <json> (an array of record ids)", "VALIDATION_ERROR", [
            `Example: --payload '["<type-id>:::<record-id>"]'`,
            `Run \`${commandPath} --help\` for usage`,
        ]);
    }
    const recordIds = parsed.filter((entry) => typeof entry === "string" && entry.length > 0);
    if (recordIds.length === 0 || recordIds.length !== parsed.length) {
        throw new AxiError("--payload must be a JSON array of record id strings", "VALIDATION_ERROR");
    }
    if (recordIds.length > 500) {
        throw new AxiError(`Klaviyo accepts at most 500 record ids per bulk delete (got ${recordIds.length})`, "VALIDATION_ERROR", [
            "Split the ids across multiple runs",
        ]);
    }
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    requireConfirm(values, commandPath, `permanently delete ${recordIds.length} object record${recordIds.length > 1 ? "s" : ""} (irreversible; runs as an async job)`);
    const payload = await ctx.client.request("POST", "/api/object-record-bulk-delete-jobs", {
        body: {
            data: {
                type: "object-record-bulk-delete-job",
                relationships: {
                    "object-records": {
                        data: recordIds.map((recordId) => ({ type: "object-record", id: recordId })),
                    },
                },
            },
        },
    });
    const row = resourceRow(payload);
    const out = compact({
        queued: `bulk delete of ${recordIds.length} record${recordIds.length > 1 ? "s" : ""}`,
        job_id: asString(row?.["id"]),
        help: ["Deletion is asynchronous; spot-check with `objects type records <type-id>`"],
    });
    return renderResult(out, json);
}
