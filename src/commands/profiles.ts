import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  parseFlags,
  parseJsonArrayFlag,
  parseJsonObjectFlag,
  requireConfirm,
  requirePositional,
  requireString,
  requiredString,
  splitCsv,
  type FlagDefinition,
  type FlagValues,
} from "../lib/args.js";
import { asRecord, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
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
import { snippet } from "../lib/truncate.js";
import type { CommandContext } from "../context.js";

export const PROFILES_HELP = `klaviyo-axi profiles - manage profiles (the people in your account)

subcommands (read):
  profiles list                      browse profiles (email/id/date filters)
  profiles get <id>                  one profile: identity, location, properties
  profiles lists <id>                lists a profile belongs to
  profiles segments <id>             segments a profile belongs to
  profiles push-tokens <id>          push tokens for a profile (tokens masked)
  profiles conversations <id>        conversations with a profile
  profiles import-jobs list          bulk import jobs (--status queued|processing|complete)
  profiles import-jobs get <id>      one import job with counts
  profiles import-jobs errors <id>   errors from an import job

subcommands (write, require --confirm):
  profiles create --email <e> [--first-name <n>] [--last-name <n>]
                   [--phone-number <p>] [--organization <o>] [--external-id <x>]
                   [--properties <json>] [--location <json>]
  profiles update <id> [flags as create]      change attributes (>=1 required)
  profiles upsert --email <e> [flags]         create-or-update by email
  profiles merge --primary-id <id> --profile-ids a,b,c
  profiles subscribe --list-id <id> --emails a@x.com,b@y.com [--consent-source <s>]
  profiles unsubscribe --list-id <id> --emails a@x.com,b@y.com
  profiles suppress --emails a@x.com,b@y.com  suppression across the account
  profiles unsuppress --emails a@x.com,b@y.com
  profiles bulk-import --list-id <id> --profiles <json array>
  profiles delete <email>           GDPR-style PERMANENT erasure (irreversible)

profiles list filters:
  --email <e>              equals(email,...)
  --phone <p>              equals(phone_number,...)
  --external-id <x>        equals(external_id,...)
  --ids a,b,c              any(id,[...])
  --created-after <date>   greater-than(created,...)  (YYYY-MM-DD or RFC 3339)
  --created-before <date>  less-than(created,...)
  --updated-after <date>   greater-than(updated,...)
  --updated-before <date>  less-than(updated,...)

bulk-import --profiles items are attribute objects or full {type,attributes}
envelopes, e.g. '[{"email":"person@example.com","first_name":"Ada"}]'

common list flags:
${CURSOR_PAGINATION_HELP}
${QUERY_FLAGS_HELP}

examples:
  klaviyo-axi profiles list --email person@example.com
  klaviyo-axi profiles list --ids id1,id2 --created-after 2026-01-01
  klaviyo-axi profiles get <id> --predictive
  klaviyo-axi profiles create --email person@example.com --first-name Ada --confirm
  klaviyo-axi profiles upsert --email person@example.com --properties '{"plan":"pro"}' --confirm
  klaviyo-axi profiles subscribe --list-id <list-id> --emails person@example.com --confirm
  klaviyo-axi profiles bulk-import --list-id <list-id> --profiles '[{"email":"person@example.com"}]' --confirm
  klaviyo-axi profiles delete person@example.com --confirm`;

// ---------------------------------------------------------------------------
// Flag sets
// ---------------------------------------------------------------------------

const LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  email: { type: "string" },
  phone: { type: "string" },
  "external-id": { type: "string" },
  ids: { type: "string" },
  "created-after": { type: "string" },
  "created-before": { type: "string" },
  "updated-after": { type: "string" },
  "updated-before": { type: "string" },
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = {
  predictive: { type: "boolean" },
  full: { type: "boolean" },
  json: { type: "boolean" },
};

const RELATED_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  json: { type: "boolean" },
};

const WRITE_ATTR_FLAGS: Record<string, FlagDefinition> = {
  email: { type: "string" },
  "first-name": { type: "string" },
  "last-name": { type: "string" },
  "phone-number": { type: "string" },
  organization: { type: "string" },
  "external-id": { type: "string" },
  properties: { type: "string" },
  location: { type: "string" },
};

const CREATE_FLAGS: Record<string, FlagDefinition> = {
  ...WRITE_ATTR_FLAGS,
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const UPDATE_FLAGS: Record<string, FlagDefinition> = {
  ...WRITE_ATTR_FLAGS,
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const UPSERT_FLAGS: Record<string, FlagDefinition> = {
  ...WRITE_ATTR_FLAGS,
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const MERGE_FLAGS: Record<string, FlagDefinition> = {
  "primary-id": { type: "string" },
  "profile-ids": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const SUBSCRIBE_FLAGS: Record<string, FlagDefinition> = {
  "list-id": { type: "string" },
  emails: { type: "string" },
  "consent-source": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const UNSUBSCRIBE_FLAGS: Record<string, FlagDefinition> = {
  "list-id": { type: "string" },
  emails: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const SUPPRESS_FLAGS: Record<string, FlagDefinition> = {
  emails: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const BULK_IMPORT_FLAGS: Record<string, FlagDefinition> = {
  "list-id": { type: "string" },
  profiles: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const IMPORT_JOBS_LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  status: { type: "string" },
  json: { type: "boolean" },
};

const IMPORT_JOB_GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" } };
const IMPORT_JOB_ERRORS_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  fields: { type: "string" },
  json: { type: "boolean" },
};

const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

// ---------------------------------------------------------------------------
// Dispatch
// ---------------------------------------------------------------------------

export async function profilesCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return profilesList(rest, ctx);
    case "get":
      return profilesGet(rest, ctx);
    case "lists":
      return profilesRelated(rest, ctx, {
        sub: "lists",
        childType: "list",
        key: "lists",
        empty: "0 lists for this profile",
        row: relatedNameRow,
        help: ["Run `klaviyo-axi lists get <id>` for list detail"],
      });
    case "segments":
      return profilesRelated(rest, ctx, {
        sub: "segments",
        childType: "segment",
        key: "segments",
        empty: "0 segments for this profile",
        row: relatedNameRow,
        help: ["Run `klaviyo-axi segments get <id>` for segment detail"],
      });
    case "push-tokens":
      return profilesRelated(rest, ctx, {
        sub: "push-tokens",
        childType: "push-token",
        key: "push_tokens",
        empty: "0 push tokens for this profile",
        row: pushTokenRow,
        help: ["Tokens are masked; run with --json for the raw payload shape"],
      });
    case "conversations":
      return profilesRelated(rest, ctx, {
        sub: "conversations",
        childType: "conversation",
        key: "conversations",
        empty: "0 conversations for this profile",
        row: conversationRow,
        help: [],
      });
    case "create":
      return profilesCreate(rest, ctx);
    case "update":
      return profilesUpdate(rest, ctx);
    case "upsert":
      return profilesUpsert(rest, ctx);
    case "merge":
      return profilesMerge(rest, ctx);
    case "subscribe":
      return subscriptionMutation("subscribe", rest, ctx);
    case "unsubscribe":
      return subscriptionMutation("unsubscribe", rest, ctx);
    case "suppress":
      return suppressionMutation("suppress", rest, ctx);
    case "unsuppress":
      return suppressionMutation("unsuppress", rest, ctx);
    case "bulk-import":
      return profilesBulkImport(rest, ctx);
    case "import-jobs":
      return profilesImportJobs(rest, ctx);
    case "delete":
      return profilesDelete(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: PROFILES_HELP };
    default:
      throw new AxiError(
        `unknown profiles subcommand: ${sub}`,
        "VALIDATION_ERROR",
        [
          "Valid subcommands: list, get, lists, segments, push-tokens, conversations, create, update, upsert, merge, subscribe, unsubscribe, suppress, unsuppress, bulk-import, import-jobs, delete",
          "Run `klaviyo-axi profiles --help` for details",
        ],
      );
  }
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** first+last joined for compact rows; undefined when the profile has neither. */
function joinName(attrs: Record<string, unknown>): string | undefined {
  const name = [asString(attrs["first_name"]), asString(attrs["last_name"])]
    .filter((part): part is string => part !== undefined)
    .join(" ");
  return name.length > 0 ? name : undefined;
}

/** Optional datetime flag parsed through toDateTime (accepts YYYY-MM-DD). */
function dateTimeFlag(values: FlagValues, name: string): string | undefined {
  const raw = values[name];
  if (raw === undefined) return undefined;
  if (typeof raw !== "string") {
    throw new AxiError(`--${name} requires a value`, "VALIDATION_ERROR");
  }
  return toDateTime(raw, name);
}

/** Spec attribute object built from the shared write flags (create/update/upsert). */
function profileWriteAttributes(values: FlagValues, commandPath: string): Record<string, unknown> {
  return compact({
    email: requireString(values, "email", commandPath),
    phone_number: requireString(values, "phone-number", commandPath),
    external_id: requireString(values, "external-id", commandPath),
    first_name: requireString(values, "first-name", commandPath),
    last_name: requireString(values, "last-name", commandPath),
    organization: requireString(values, "organization", commandPath),
    location: parseJsonObjectFlag(values, "location"),
    properties: parseJsonObjectFlag(values, "properties"),
  });
}

/**
 * Resolve an email address to a Klaviyo profile id with one
 * GET /api/profiles?filter=equals(email,...) call. Klaviyo has no
 * email-keyed GET, so this is the canonical lookup; it throws NOT_FOUND
 * when nothing matches. Callers must gate mutations BEFORE calling this.
 */
export async function resolveProfileIdByEmail(
  ctx: CommandContext,
  email: string,
  commandPath: string,
): Promise<string> {
  const payload = await ctx.client.request("GET", "/api/profiles", {
    query: { "page[size]": 1, filter: filterEquals("email", email) },
  });
  const row = resourceRows(payload)[0];
  const id = asString(row?.["id"]);
  if (id === undefined) {
    throw new AxiError(`no profile found with email ${email}`, "NOT_FOUND", [
      "Run `klaviyo-axi profiles list --email <address>` to check the address",
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  return id;
}

/** Mask a push token to its last 4 characters (e.g. "…abcd"). */
function maskToken(token: string | undefined): string | undefined {
  if (token === undefined) return undefined;
  if (token.length <= 4) return `…${"*".repeat(token.length)}`;
  return `…${token.slice(-4)}`;
}

/** Compact a nested value (predictive analytics entries) to a snippet. */
function compactNested(value: object): string | undefined {
  return snippet(JSON.stringify(value), 100);
}

function compactPredictive(pa: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(pa)) {
    if (value === null || value === undefined) continue;
    if (typeof value === "object") {
      const text = compactNested(value);
      if (text !== undefined) out[key] = text;
    } else {
      out[key] = value;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

function profileListRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    email: asString(attrs["email"]),
    name: joinName(attrs),
    created: asString(attrs["created"]),
    updated: asString(attrs["updated"]),
  });
}

async function profilesList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi profiles list";
  const { values } = parseFlags(args, commandPath, LIST_FLAGS);
  const page = resolvePagination(values);
  const email = requireString(values, "email", commandPath);
  const phone = requireString(values, "phone", commandPath);
  const externalId = requireString(values, "external-id", commandPath);
  const ids = splitCsv(values["ids"] as string | undefined);
  const createdAfter = dateTimeFlag(values, "created-after");
  const createdBefore = dateTimeFlag(values, "created-before");
  const updatedAfter = dateTimeFlag(values, "updated-after");
  const updatedBefore = dateTimeFlag(values, "updated-before");
  const rawFilter = requireString(values, "filter", commandPath);
  const sort = requireString(values, "sort", commandPath);
  const fields = requireString(values, "fields", commandPath);
  const include = requireString(values, "include", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  // Filter fields per the get_profiles spec: id/email/phone_number/external_id
  // accept any/equals; created/updated accept greater-than/less-than.
  const built = mergeFilters(
    rawFilter,
    andFilters([
      email !== undefined ? filterEquals("email", email) : undefined,
      phone !== undefined ? filterEquals("phone_number", phone) : undefined,
      externalId !== undefined ? filterEquals("external_id", externalId) : undefined,
      filterAny("id", ids),
      createdAfter !== undefined ? filterCompare("greater-than", "created", createdAfter) : undefined,
      createdBefore !== undefined ? filterCompare("less-than", "created", createdBefore) : undefined,
      updatedAfter !== undefined ? filterCompare("greater-than", "updated", updatedAfter) : undefined,
      updatedBefore !== undefined ? filterCompare("less-than", "updated", updatedBefore) : undefined,
    ]),
  );

  const payload = await ctx.client.request("GET", "/api/profiles", {
    query: {
      ...paginationQuery(page),
      filter: built,
      sort,
      "fields[profile]": fields,
      include,
    },
  });
  const rows = resourceRows(payload).map(profileListRow);
  const out = listEnvelope("profiles", rows, payload, page, "0 profiles", [
    "Run `klaviyo-axi profiles get <id>` for one profile",
    "Run `klaviyo-axi profiles create --email <e> --confirm` to add one",
  ]);
  return renderResult(out, json);
}

async function profilesGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi profiles get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const predictive = values["predictive"] === true;
  const full = values["full"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/profiles/${encodeURIComponent(id)}`, {
    query: {
      // Side-load list/segment linkage so relationship ids are present.
      include: "lists,segments",
      "fields[list]": "name",
      "fields[segment]": "name",
      "additional-fields[profile]": predictive ? "predictive_analytics" : undefined,
    },
  });
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no profile found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi profiles list` to see profiles",
    ]);
  }
  const attrs = attributesOf(row);
  const location = asRecord(attrs["location"]);
  const properties = asRecord(attrs["properties"]);
  const predictiveAnalytics = asRecord(attrs["predictive_analytics"]);
  const listIds = relationshipIds(row, "lists");
  const segmentIds = relationshipIds(row, "segments");
  const out = compact({
    profile: compact({
      id: asString(row["id"]),
      email: asString(attrs["email"]),
      phone_number: asString(attrs["phone_number"]),
      external_id: asString(attrs["external_id"]),
      first_name: asString(attrs["first_name"]),
      last_name: asString(attrs["last_name"]),
      organization: asString(attrs["organization"]),
      locale: asString(attrs["locale"]),
      title: asString(attrs["title"]),
      location: location === undefined ? undefined : full ? location : snippet(JSON.stringify(location), 140),
      properties:
        properties === undefined ? undefined : full ? properties : snippet(JSON.stringify(properties), 160),
      created: asString(attrs["created"]),
      updated: asString(attrs["updated"]),
    }),
    predictive_analytics:
      predictiveAnalytics === undefined ? undefined : full ? predictiveAnalytics : compactPredictive(predictiveAnalytics),
    list_ids: listIds.length > 0 ? listIds : undefined,
    segment_ids: segmentIds.length > 0 ? segmentIds : undefined,
    help: [
      "Run `klaviyo-axi profiles lists <id>` or `profiles segments <id>` for membership",
      "Run `klaviyo-axi profiles update <id> --first-name \"...\" --confirm` to change attributes",
    ],
  });
  return renderResult(out, json);
}

function relatedNameRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({ id: asString(row["id"]), name: asString(attrs["name"]) });
}

function pushTokenRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    token: maskToken(asString(attrs["token"])),
    platform: asString(attrs["platform"]),
    enablement_status: asString(attrs["enablement_status"]),
  });
}

function conversationRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({ id: asString(row["id"]), channel: asString(attrs["channel"]) });
}

interface RelatedSpec {
  /** URL segment + subcommand name (lists, segments, push-tokens, conversations). */
  sub: string;
  /** Primary resource type of the child collection (sparse-fieldset param). */
  childType: string;
  /** Output key for the row array. */
  key: string;
  empty: string;
  row: (row: Record<string, unknown>) => Record<string, unknown>;
  help: string[];
}

async function profilesRelated(args: string[], ctx: CommandContext, spec: RelatedSpec): Promise<AxiRenderable> {
  const commandPath = `klaviyo-axi profiles ${spec.sub}`;
  const { values, positionals } = parseFlags(args, commandPath, RELATED_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const page = resolvePagination(values);
  const rawFilter = requireString(values, "filter", commandPath);
  const sort = requireString(values, "sort", commandPath);
  const fields = requireString(values, "fields", commandPath);
  const include = requireString(values, "include", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/profiles/${encodeURIComponent(id)}/${spec.sub}`, {
    query: {
      ...paginationQuery(page),
      filter: rawFilter,
      sort,
      [`fields[${spec.childType}]`]: fields,
      include,
    },
  });
  const rows = resourceRows(payload).map(spec.row);
  const out = listEnvelope(spec.key, rows, payload, page, spec.empty, spec.help);
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// Writes (create / update / upsert)
// ---------------------------------------------------------------------------

async function profilesCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi profiles create";
  const { values } = parseFlags(args, commandPath, CREATE_FLAGS);
  const email = requiredString(values, "email", commandPath);
  const attributes = profileWriteAttributes(values, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `create profile ${email}`);

  const payload = await ctx.client.request("POST", "/api/profiles", {
    body: { data: { type: "profile", attributes } },
  });
  const row = resourceRow(payload);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    email: asString(attributesOf(row)["email"]) ?? email,
    help: [
      "Run `klaviyo-axi profiles get <id>` to verify",
      "Run `klaviyo-axi profiles subscribe --list-id <id> --emails <e> --confirm` to record list consent",
    ],
  });
  return renderResult(out, json);
}

async function profilesUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi profiles update";
  const { values, positionals } = parseFlags(args, commandPath, UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const attributes = profileWriteAttributes(values, commandPath);
  if (Object.keys(attributes).length === 0) {
    throw new AxiError("profiles update requires at least one change flag", "VALIDATION_ERROR", [
      "Set e.g. --first-name, --last-name, --phone-number, --properties, or --location",
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const changed = Object.keys(attributes).join(", ");
  requireConfirm(values, commandPath, `update profile ${id} (${changed})`);

  const payload = await ctx.client.request("PATCH", `/api/profiles/${encodeURIComponent(id)}`, {
    body: { data: { type: "profile", id, attributes } },
  });
  const row = resourceRow(payload);
  const out = compact({
    updated: asString(row?.["id"]) ?? id,
    changed,
    help: ["Run `klaviyo-axi profiles get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function profilesUpsert(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi profiles upsert";
  const { values } = parseFlags(args, commandPath, UPSERT_FLAGS);
  const email = requiredString(values, "email", commandPath);
  const attributes = profileWriteAttributes(values, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `create-or-update profile ${email} by email`);

  const payload = await ctx.client.request("POST", "/api/profile-import", {
    body: { data: { type: "profile", attributes } },
  });
  const row = resourceRow(payload);
  const out = compact({
    upserted: asString(row?.["id"]) ?? email,
    email: asString(attributesOf(row)["email"]) ?? email,
    help: ["Run `klaviyo-axi profiles get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function profilesMerge(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi profiles merge";
  const { values } = parseFlags(args, commandPath, MERGE_FLAGS);
  const primaryId = requiredString(values, "primary-id", commandPath);
  const profileIds = splitCsv(values["profile-ids"] as string | undefined);
  if (profileIds.length === 0) {
    throw new AxiError("profiles merge requires --profile-ids <id,...>", "VALIDATION_ERROR", [
      "Find profile ids with `klaviyo-axi profiles list`",
    ]);
  }
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(
    values,
    commandPath,
    `merge ${profileIds.length} profile${profileIds.length > 1 ? "s" : ""} into primary profile ${primaryId} (the others are absorbed and cease to exist)`,
  );

  // ProfileMergeQuery: the primary profile is the resource id; the profiles
  // relationship lists the profiles to merge into it.
  const payload = await ctx.client.request("POST", "/api/profile-merge", {
    body: {
      data: {
        type: "profile-merge",
        id: primaryId,
        relationships: {
          profiles: { data: profileIds.map((profileId) => ({ type: "profile", id: profileId })) },
        },
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    merged: asString(row?.["id"]) ?? primaryId,
    absorbed: profileIds.length,
    help: [
      "Run `klaviyo-axi profiles get <id>` to inspect the merged profile",
      "Merges are asynchronous; allow a few seconds before verifying",
    ],
  });
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// Consent + suppression jobs
// ---------------------------------------------------------------------------

async function subscriptionMutation(
  action: "subscribe" | "unsubscribe",
  args: string[],
  ctx: CommandContext,
): Promise<AxiRenderable> {
  const commandPath = `klaviyo-axi profiles ${action}`;
  const { values } = parseFlags(args, commandPath, action === "subscribe" ? SUBSCRIBE_FLAGS : UNSUBSCRIBE_FLAGS);
  const listId = requiredString(values, "list-id", commandPath);
  const emails = splitCsv(values["emails"] as string | undefined);
  if (emails.length === 0) {
    throw new AxiError(`profiles ${action} requires --emails <a@x.com,...>`, "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  const consentSource = requireString(values, "consent-source", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const consent = action === "subscribe" ? "SUBSCRIBED" : "UNSUBSCRIBED";
  const preview =
    action === "subscribe"
      ? `record email marketing consent (SUBSCRIBED) for ${emails.length} profile${emails.length > 1 ? "s" : ""} and subscribe them to list ${listId}`
      : `withdraw email marketing consent (UNSUBSCRIBED) for ${emails.length} profile${emails.length > 1 ? "s" : ""} on list ${listId}`;
  requireConfirm(values, commandPath, preview);

  const payload = await ctx.client.request(
    "POST",
    action === "subscribe"
      ? "/api/profile-subscription-bulk-create-jobs"
      : "/api/profile-subscription-bulk-delete-jobs",
    {
      body: {
        data: {
          type:
            action === "subscribe"
              ? "profile-subscription-bulk-create-job"
              : "profile-subscription-bulk-delete-job",
          attributes: compact({
            custom_source: consentSource,
            profiles: {
              data: emails.map((email) => ({
                type: "profile",
                attributes: { email, subscriptions: { email: { marketing: { consent } } } },
              })),
            },
          }),
          relationships: { list: { data: { type: "list", id: listId } } },
        },
      },
    },
  );
  const row = resourceRow(payload);
  const out = compact({
    result: `${action} job queued for ${emails.length} profile${emails.length > 1 ? "s" : ""} on list ${listId}`,
    job_id: asString(row?.["id"]),
    status: asString(attributesOf(row)["status"]),
    help: [
      "Consent jobs are asynchronous; allow a few seconds before verifying",
      `Run \`klaviyo-axi lists profiles ${listId}\` to verify membership`,
    ],
  });
  return renderResult(out, json);
}

async function suppressionMutation(
  action: "suppress" | "unsuppress",
  args: string[],
  ctx: CommandContext,
): Promise<AxiRenderable> {
  const commandPath = `klaviyo-axi profiles ${action}`;
  const { values } = parseFlags(args, commandPath, SUPPRESS_FLAGS);
  const emails = splitCsv(values["emails"] as string | undefined);
  if (emails.length === 0) {
    throw new AxiError(`profiles ${action} requires --emails <a@x.com,...>`, "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const preview =
    action === "suppress"
      ? `suppress ${emails.length} email address${emails.length > 1 ? "es" : ""} from email across the ENTIRE account (not just one list)`
      : `remove account-wide suppression for ${emails.length} email address${emails.length > 1 ? "es" : ""}`;
  requireConfirm(values, commandPath, preview);

  const payload = await ctx.client.request(
    "POST",
    action === "suppress"
      ? "/api/profile-suppression-bulk-create-jobs"
      : "/api/profile-suppression-bulk-delete-jobs",
    {
      body: {
        data: {
          type:
            action === "suppress"
              ? "profile-suppression-bulk-create-job"
              : "profile-suppression-bulk-delete-job",
          attributes: {
            profiles: {
              data: emails.map((email) => ({ type: "profile", attributes: { email } })),
            },
          },
        },
      },
    },
  );
  const row = resourceRow(payload);
  const out = compact({
    result: `${action} job queued for ${emails.length} email address${emails.length > 1 ? "es" : ""}`,
    job_id: asString(row?.["id"]),
    status: asString(attributesOf(row)["status"]),
    help: [
      "Suppression jobs are asynchronous; allow a few seconds before verifying",
      "Run `klaviyo-axi profiles get <id>` with subscriptions to inspect consent state",
    ],
  });
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// Bulk import + import jobs
// ---------------------------------------------------------------------------

/**
 * Normalize a --profiles array item into a ProfileUpsertQueryResourceObject.
 * Accepts either a full {type,attributes} envelope or a bare attributes
 * object; anything else is rejected as VALIDATION_ERROR.
 */
function importProfileItem(item: unknown, index: number): Record<string, unknown> {
  const record = asRecord(item);
  if (record === undefined) {
    throw new AxiError(
      `--profiles item ${index} must be an object, got: ${JSON.stringify(item).slice(0, 80)}`,
      "VALIDATION_ERROR",
    );
  }
  if (record["attributes"] !== undefined) {
    const attributes = asRecord(record["attributes"]);
    if (attributes === undefined) {
      throw new AxiError(`--profiles item ${index} has a non-object attributes field`, "VALIDATION_ERROR");
    }
    return { type: "profile", ...compact({ id: asString(record["id"]) }), attributes };
  }
  return { type: "profile", attributes: record };
}

async function profilesBulkImport(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi profiles bulk-import";
  const { values } = parseFlags(args, commandPath, BULK_IMPORT_FLAGS);
  const listId = requiredString(values, "list-id", commandPath);
  const profiles = parseJsonArrayFlag(values, "profiles");
  if (profiles === undefined) {
    throw new AxiError("profiles bulk-import requires --profiles <json array>", "VALIDATION_ERROR", [
      `Example: --profiles '[{"email":"person@example.com"}]'`,
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  if (profiles.length === 0) {
    throw new AxiError("--profiles must contain at least one profile", "VALIDATION_ERROR");
  }
  const data = profiles.map((item, index) => importProfileItem(item, index));
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(
    values,
    commandPath,
    `queue a bulk import of ${data.length} profile${data.length > 1 ? "s" : ""} into list ${listId}`,
  );

  const payload = await ctx.client.request("POST", "/api/profile-bulk-import-jobs", {
    body: {
      data: {
        type: "profile-bulk-import-job",
        attributes: { profiles: { data } },
        relationships: { lists: { data: [{ type: "list", id: listId }] } },
      },
    },
  });
  const row = resourceRow(payload);
  const jobId = asString(row?.["id"]);
  const out = compact({
    job_id: jobId ?? "queued",
    status: asString(attributesOf(row)["status"]),
    total: attributesOf(row)["total_count"] ?? data.length,
    help: [
      "Run `klaviyo-axi profiles import-jobs get <job_id>` to poll status",
      "Run `klaviyo-axi profiles import-jobs errors <job_id>` for failed rows",
    ],
  });
  return renderResult(out, json);
}

async function profilesImportJobs(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return importJobsList(rest, ctx);
    case "get":
      return importJobsGet(rest, ctx);
    case "errors":
      return importJobsErrors(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: PROFILES_HELP };
    default:
      throw new AxiError(
        `unknown profiles import-jobs subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Valid subcommands: list, get, errors", "Run `klaviyo-axi profiles --help` for details"],
      );
  }
}

function importJobRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    status: asString(attrs["status"]),
    created_at: asString(attrs["created_at"]),
    total_count: attrs["total_count"],
    completed_count: attrs["completed_count"],
    failed_count: attrs["failed_count"],
  });
}

async function importJobsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi profiles import-jobs list";
  const { values } = parseFlags(args, commandPath, IMPORT_JOBS_LIST_FLAGS);
  const page = resolvePagination(values);
  const status = requireString(values, "status", commandPath);
  const rawFilter = requireString(values, "filter", commandPath);
  const sort = requireString(values, "sort", commandPath);
  const fields = requireString(values, "fields", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  // Import-job filters per spec: status equals/any + raw passthrough.
  const filter = mergeFilters(rawFilter, status !== undefined ? filterEquals("status", status) : undefined);
  const payload = await ctx.client.request("GET", "/api/profile-bulk-import-jobs", {
    query: {
      ...paginationQuery(page),
      filter,
      sort,
      "fields[profile-bulk-import-job]": fields,
    },
  });
  const rows = resourceRows(payload).map(importJobRow);
  const out = listEnvelope("import_jobs", rows, payload, page, "0 import jobs", [
    "Run `klaviyo-axi profiles import-jobs get <id>` for one job",
    "Run `klaviyo-axi profiles import-jobs errors <id>` for failures",
  ]);
  return renderResult(out, json);
}

async function importJobsGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi profiles import-jobs get";
  const { values, positionals } = parseFlags(args, commandPath, IMPORT_JOB_GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/profile-bulk-import-jobs/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no import job found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi profiles import-jobs list` to see jobs",
    ]);
  }
  const attrs = attributesOf(row);
  const out = compact({
    job: compact({
      id: asString(row["id"]),
      status: asString(attrs["status"]),
      created_at: asString(attrs["created_at"]),
      started_at: asString(attrs["started_at"]),
      completed_at: asString(attrs["completed_at"]),
      total_count: attrs["total_count"],
      completed_count: attrs["completed_count"],
      failed_count: attrs["failed_count"],
    }),
    help: [
      "Run `klaviyo-axi profiles import-jobs errors <id>` for failed rows",
      "Poll until status is complete or cancelled",
    ],
  });
  return renderResult(out, json);
}

async function importJobsErrors(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi profiles import-jobs errors";
  const { values, positionals } = parseFlags(args, commandPath, IMPORT_JOB_ERRORS_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const page = resolvePagination(values);
  const fields = requireString(values, "fields", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request(
    "GET",
    `/api/profile-bulk-import-jobs/${encodeURIComponent(id)}/import-errors`,
    { query: { ...paginationQuery(page), "fields[import-error]": fields } },
  );
  const rows = resourceRows(payload).map((row) => {
    const attrs = attributesOf(row);
    return compact({
      id: asString(row["id"]),
      code: asString(attrs["code"]),
      title: snippet(asString(attrs["title"]), 80),
      detail: snippet(asString(attrs["detail"]), 140),
    });
  });
  const out = listEnvelope("errors", rows, payload, page, "0 import errors", [
    "A job with errors still imports the rows that validated",
    "Run `klaviyo-axi profiles import-jobs get <id>` for job status",
  ]);
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// GDPR deletion
// ---------------------------------------------------------------------------

async function profilesDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi profiles delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const email = requirePositional(positionals, 0, "email", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  // LOUD gate — verified BEFORE any network call, including the email -> id
  // resolution below. This is a GDPR-style erasure, not a list removal.
  if (values["confirm"] !== true) {
    throw new AxiError(
      `profiles delete requires --confirm: this submits a GDPR-style data-privacy deletion job for ${email} that PERMANENTLY and IRREVERSIBLY erases the profile AND all associated personal data (events, email/SMS history, metrics, custom properties). It goes far beyond removing the person from lists.`,
      "VALIDATION_ERROR",
      [
        "The erasure cannot be undone once the job processes",
        "To only remove them from one list, use `klaviyo-axi lists remove` instead",
        `Rerun with --confirm to request erasure of ${email}`,
      ],
    );
  }
  const profileId = await resolveProfileIdByEmail(ctx, email, commandPath);
  await ctx.client.request("POST", "/api/data-privacy-deletion-jobs", {
    body: {
      data: {
        type: "data-privacy-deletion-job",
        attributes: {
          profile: { data: { type: "profile", id: profileId, attributes: { email } } },
        },
      },
    },
  });
  const out = compact({
    result: `deletion job requested for ${email}`,
    profile_id: profileId,
    help: [
      "Erasure is asynchronous; Klaviyo processes data-privacy jobs within their compliance window",
      "Run `klaviyo-axi profiles list --email <address>` later to verify the profile is gone",
    ],
  });
  return renderResult(out, json);
}
