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
  splitCsv,
  type FlagDefinition,
} from "../lib/args.js";
import { asRecord, asRecordArray, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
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
  relationshipIds,
  resolvePagination,
  resourceRow,
  resourceRows,
  type ResolvedPagination,
} from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

export const LISTS_HELP = `klaviyo-axi lists - manage lists (suppression-free audience groups)

subcommands (read):
  lists list               browse lists (name/id filters)
  lists get <id>           one list: name, opt-in, counts
  lists profiles <id>      profiles in a list (cursors)
  lists tags <id>          tags on a list
  lists flows <id>         flows triggered by list membership

subcommands (write, require --confirm):
  lists create --name <n>              new list (--opt-in-process single|double)
  lists update <id> --name <n>         rename
  lists add <id> --profile-ids a,b,c   add profiles to the list
  lists remove <id> --profile-ids ...  remove profiles from the list
  lists delete <id>                    delete the list (profiles unaffected)

common list flags:
${CURSOR_PAGINATION_HELP}
${QUERY_FLAGS_HELP}

examples:
  klaviyo-axi lists list --limit 20
  klaviyo-axi lists list --name-exact "Newsletter"
  klaviyo-axi lists profiles abc123 --limit 50
  klaviyo-axi lists create --name "Smoke Test" --confirm
  klaviyo-axi lists add abc123 --profile-ids id1,id2 --confirm`;

const LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  "name-contains": { type: "string" },
  "name-exact": { type: "string" },
  ids: { type: "string" },
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" } };
const PROFILES_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  email: { type: "string" },
  json: { type: "boolean" },
};

const CREATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  "opt-in-process": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const UPDATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const MEMBERSHIP_FLAGS: Record<string, FlagDefinition> = {
  "profile-ids": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

export async function listsCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return listsList(rest, ctx);
    case "get":
      return listsGet(rest, ctx);
    case "profiles":
      return listsProfiles(rest, ctx);
    case "tags":
      return listsTags(rest, ctx);
    case "flows":
      return listsFlows(rest, ctx);
    case "create":
      return listsCreate(rest, ctx);
    case "update":
      return listsUpdate(rest, ctx);
    case "add":
      return listsAdd(rest, ctx);
    case "remove":
      return listsRemove(rest, ctx);
    case "delete":
      return listsDelete(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: LISTS_HELP };
    default:
      throw new AxiError(
        `unknown lists subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi lists --help` to see subcommands"],
      );
  }
}

function listRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    name: asString(attrs["name"]),
    created: asString(attrs["created"]),
    updated: asString(attrs["updated"]),
  });
}

const LIST_PAGE_MAX = 10; // Klaviyo caps /api/lists page[size] at 10 despite docs

async function listsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi lists list";
  const { values } = parseFlags(args, commandPath, LIST_FLAGS);
  const page = resolvePagination(values, { pageSize: LIST_PAGE_MAX, max: LIST_PAGE_MAX });
  const nameContains = requireString(values, "name-contains", commandPath);
  const nameExact = requireString(values, "name-exact", commandPath);
  const ids = splitCsv(values["ids"] as string | undefined);
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const built = mergeFilters(
    rawFilter,
    andFilters([
      nameExact !== undefined ? filterEquals("name", nameExact) : undefined,
      filterAny("id", ids),
    ]),
  );
  // `contains` must be expressed in a raw filter; guide the agent there.
  if (nameContains !== undefined && rawFilter === undefined) {
    throw new AxiError(
      "--name-contains is not supported by Klaviyo's list filter; use --filter instead",
      "VALIDATION_ERROR",
      [`Example: --filter 'contains(name,"Newsletter")'`],
    );
  }

  const payload = await ctx.client.request("GET", "/api/lists", {
    query: {
      ...paginationQuery(page),
      filter: built,
      sort: requireString(values, "sort", commandPath),
    },
  });
  const rows = resourceRows(payload).map(listRow);
  const out = listEnvelope("lists", rows, payload, page, "0 lists", [
    "Run `klaviyo-axi lists get <id>` for one list",
    "Run `klaviyo-axi lists create --name \"...\" --confirm` to add one",
  ]);
  return renderResult(out, json);
}

async function listsGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi lists get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/lists/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no list found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi lists list` to see lists",
    ]);
  }
  const attrs = attributesOf(row);
  const out = compact({
    list: compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      opt_in_process: asString(attrs["opt_in_process"]),
      created: asString(attrs["created"]),
      updated: asString(attrs["updated"]),
    }),
    tag_ids: relationshipIds(row, "tags"),
    help: [
      "Run `klaviyo-axi lists profiles <id>` to browse members",
      "Run `klaviyo-axi lists add <id> --profile-ids ... --confirm` to add profiles",
    ],
  });
  return renderResult(out, json);
}

async function listsProfiles(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi lists profiles";
  const { values, positionals } = parseFlags(args, commandPath, PROFILES_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const page = resolvePagination(values);
  const email = requireString(values, "email", commandPath);
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const filter = mergeFilters(rawFilter, email !== undefined ? `equals(email,"${email}")` : undefined);
  const payload = await ctx.client.request("GET", `/api/lists/${encodeURIComponent(id)}/profiles`, {
    query: { ...paginationQuery(page), filter },
  });
  const rows = resourceRows(payload).map((row) => {
    const attrs = attributesOf(row);
    return compact({
      id: asString(row["id"]),
      email: asString(attrs["email"]),
      name: [asString(attrs["first_name"]), asString(attrs["last_name"])]
        .filter((p): p is string => p !== undefined)
        .join(" ") || undefined,
      created: asString(attrs["created"]),
    });
  });
  const out = listEnvelope("profiles", rows, payload, page, "0 profiles in this list", [
    "Run `klaviyo-axi profiles get <id>` for one profile",
    "Run `klaviyo-axi lists remove <id> --profile-ids ... --confirm` to remove members",
  ]);
  return renderResult(out, json);
}

async function listsTags(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi lists tags";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/lists/${encodeURIComponent(id)}/tags`);
  const rows = resourceRows(payload).map((row) =>
    compact({ id: asString(row["id"]), name: asString(attributesOf(row)["name"]) }),
  );
  const page: ResolvedPagination = { pageSize: 100 };
  const out = listEnvelope("tags", rows, payload, page, "0 tags on this list");
  return renderResult(out, json);
}

async function listsFlows(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi lists flows";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/lists/${encodeURIComponent(id)}/flow-triggers`);
  const rows = resourceRows(payload).map((row) =>
    compact({
      id: asString(row["id"]),
      name: asString(attributesOf(row)["name"]),
      status: asString(attributesOf(row)["status"]),
      archived: asRecord(row["attributes"])?.["archived"] === true ? true : undefined,
    }),
  );
  const page: ResolvedPagination = { pageSize: 100 };
  const out = listEnvelope("flows", rows, payload, page, "0 flows triggered by this list", [
    "Run `klaviyo-axi flows get <id>` for flow detail",
  ]);
  return renderResult(out, json);
}

async function listsCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi lists create";
  const { values } = parseFlags(args, commandPath, CREATE_FLAGS);
  const name = requireString(values, "name", commandPath) ?? "";
  if (name === "") {
    throw new AxiError("lists create requires --name", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  const optIn = oneOf(values, "opt-in-process", ["single_opt_in", "double_opt_in"] as const);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `create list "${name}"`);

  const payload = await ctx.client.request("POST", "/api/lists", {
    body: {
      data: {
        type: "list",
        attributes: compact({ name, opt_in_process: optIn }),
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    name,
    help: [
      "Run `klaviyo-axi lists profiles <id>` to inspect it",
      "Run `klaviyo-axi lists add <id> --profile-ids ... --confirm` to add profiles",
    ],
  });
  return renderResult(out, json);
}

async function listsUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi lists update";
  const { values, positionals } = parseFlags(args, commandPath, UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (name === undefined) {
    throw new AxiError("lists update requires --name", "VALIDATION_ERROR");
  }
  requireConfirm(values, commandPath, `rename list ${id} to "${name}"`);

  const payload = await ctx.client.request("PATCH", `/api/lists/${encodeURIComponent(id)}`, {
    body: { data: { type: "list", id, attributes: { name } } },
  });
  const row = asRecord(payload?.["data"]);
  const out = compact({
    updated: id,
    name: asString(attributesOf(row)["name"]) ?? name,
    help: ["Run `klaviyo-axi lists get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function listsAdd(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  return membershipMutation("add", args, ctx);
}

async function listsRemove(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  return membershipMutation("remove", args, ctx);
}

async function membershipMutation(
  action: "add" | "remove",
  args: string[],
  ctx: CommandContext,
): Promise<AxiRenderable> {
  const commandPath = `klaviyo-axi lists ${action}`;
  const { values, positionals } = parseFlags(args, commandPath, MEMBERSHIP_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  const profileIds = splitCsv(values["profile-ids"] as string | undefined);
  requireApiKey(ctx, commandPath);
  if (profileIds.length === 0) {
    throw new AxiError(`lists ${action} requires --profile-ids <id,...>`, "VALIDATION_ERROR", [
      "Find profile ids with `klaviyo-axi profiles list`",
    ]);
  }
  requireConfirm(
    values,
    commandPath,
    `${action} ${profileIds.length} profile${profileIds.length > 1 ? "s" : ""} ${action === "add" ? "to" : "from"} list ${id}`,
  );

  await ctx.client.request(
    action === "add" ? "POST" : "DELETE",
    `/api/lists/${encodeURIComponent(id)}/relationships/profiles`,
    { body: { data: profileIds.map((profileId) => ({ type: "profile", id: profileId })) } },
  );
  const out = compact({
    result: `${profileIds.length} profile${profileIds.length > 1 ? "s" : ""} ${action === "add" ? "added to" : "removed from"} list ${id}`,
    help: [
      "Run `klaviyo-axi lists profiles <id> --limit 100` to verify",
      "List membership changes can take a few seconds to reflect",
    ],
  });
  return renderResult(out, json);
}

async function listsDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi lists delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete list ${id} (profiles are NOT deleted)`);

  await ctx.client.request("DELETE", `/api/lists/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi lists list` to verify"],
  });
  return renderResult(out, json);
}
