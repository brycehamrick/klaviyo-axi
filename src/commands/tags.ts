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
import { asRecord, asRecordArray, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import {
  attributesOf,
  CURSOR_PAGINATION_HELP,
  filterEquals,
  listEnvelope,
  mergeFilters,
  andFilters,
  includedMap,
  paginationQuery,
  PAGINATION_FLAGS,
  QUERY_FLAGS,
  QUERY_FLAGS_HELP,
  quoteFilterValue,
  relationshipId,
  relationshipIds,
  resolvePagination,
  resourceRow,
  resourceRows,
  type ResolvedPagination,
} from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

/** `contains(field,"x")` — allowed on tags/tag-groups/forms/templates name filters. */
function filterContains(field: string, value: string): string {
  return `contains(${field},${quoteFilterValue(value)})`;
}

export const TAGS_HELP = `klaviyo-axi tags - manage tags and tag groups

subcommands (read):
  tags list                    browse tags (name filters)
  tags get <id>                one tag: name + group
  tags tagged <id>             what a tag is applied to (campaigns, flows, lists, segments)
  tags groups                  browse tag groups
  tags group get <id>          one tag group
  tags group tags <id>         tags inside a tag group

subcommands (write, require --confirm):
  tags create --name <n> [--group-id <id>]        new tag
  tags update <id> --name <n>                     rename a tag
  tags delete <id>                                delete tag (removes it everywhere)
  tags group create --name <n> [--exclusive]      new tag group
  tags group update <id> --name <n>               rename a tag group
  tags group delete <id>                          delete group and its tags
  tags apply <id> --campaign-ids a,b              apply tag to campaigns
               (--campaign-ids | --flow-ids | --list-ids | --segment-ids)
  tags remove <id> --campaign-ids a,b             remove tag from targets
               (--campaign-ids | --flow-ids | --list-ids | --segment-ids)

common list flags:
${CURSOR_PAGINATION_HELP}
${QUERY_FLAGS_HELP}

examples:
  klaviyo-axi tags list --limit 20
  klaviyo-axi tags list --name-contains "priority"
  klaviyo-axi tags create --name "Q4 Push" --confirm
  klaviyo-axi tags apply abc123 --list-ids L1,L2 --confirm`;

/** Klaviyo caps /api/tags at page[size] 50 and /api/tag-groups at 25. */
const TAGS_PAGE_MAX = 50;
const TAG_GROUPS_PAGE_MAX = 25;

const TAG_LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  "name-contains": { type: "string" },
  "name-exact": { type: "string" },
  json: { type: "boolean" },
};

const GROUP_LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  "name-contains": { type: "string" },
  "name-exact": { type: "string" },
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" } };

const TAG_CREATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  "group-id": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const TAG_UPDATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

const GROUP_CREATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  exclusive: { type: "boolean" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const GROUP_UPDATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const TARGET_FLAGS: Record<string, FlagDefinition> = {
  "campaign-ids": { type: "string" },
  "flow-ids": { type: "string" },
  "list-ids": { type: "string" },
  "segment-ids": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

/** tag relationship name + JSON:API resource type for each target flag */
const TAG_TARGETS = [
  { flag: "campaign-ids", relationship: "campaigns", type: "campaign", label: "campaigns" },
  { flag: "flow-ids", relationship: "flows", type: "flow", label: "flows" },
  { flag: "list-ids", relationship: "lists", type: "list", label: "lists" },
  { flag: "segment-ids", relationship: "segments", type: "segment", label: "segments" },
] as const;

function clampPage(page: ResolvedPagination, max: number): ResolvedPagination {
  return { ...page, pageSize: Math.min(page.pageSize, max) };
}

export async function tagsCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return tagsList(rest, ctx);
    case "get":
      return tagsGet(rest, ctx);
    case "tagged":
      return tagsTagged(rest, ctx);
    case "groups":
      return tagGroupsList(rest, ctx);
    case "group":
      return tagGroupDispatch(rest, ctx);
    case "create":
      return tagsCreate(rest, ctx);
    case "update":
      return tagsUpdate(rest, ctx);
    case "delete":
      return tagsDelete(rest, ctx);
    case "apply":
      return tagTargetMutation("apply", rest, ctx);
    case "remove":
      return tagTargetMutation("remove", rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: TAGS_HELP };
    default:
      throw new AxiError(
        `unknown tags subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi tags --help` to see subcommands"],
      );
  }
}

async function tagGroupDispatch(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "get":
      return tagGroupGet(rest, ctx);
    case "tags":
      return tagGroupTags(rest, ctx);
    case "create":
      return tagGroupCreate(rest, ctx);
    case "update":
      return tagGroupUpdate(rest, ctx);
    case "delete":
      return tagGroupDelete(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: TAGS_HELP };
    default:
      throw new AxiError(
        `unknown tags group subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi tags group --help` to see subcommands"],
      );
  }
}

function tagGroupName(payload: Record<string, unknown> | null): string | undefined {
  const group = includedMap(payload).get("tag-group");
  return group === undefined ? undefined : asString(attributesOf(group)["name"]);
}

async function tagsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi tags list";
  const { values } = parseFlags(args, commandPath, TAG_LIST_FLAGS);
  const page = clampPage(resolvePagination(values), TAGS_PAGE_MAX);
  const nameContains = requireString(values, "name-contains", commandPath);
  const nameExact = requireString(values, "name-exact", commandPath);
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const filter = mergeFilters(
    rawFilter,
    andFilters([
      nameContains !== undefined ? filterContains("name", nameContains) : undefined,
      nameExact !== undefined ? filterEquals("name", nameExact) : undefined,
    ]),
  );
  const payload = await ctx.client.request("GET", "/api/tags", {
    query: {
      ...paginationQuery(page),
      filter,
      sort: requireString(values, "sort", commandPath),
      include: "tag-group",
    },
  });
  const groups = includedMap(payload);
  const rows = resourceRows(payload).map((row) => {
    const groupId = relationshipId(row, "tag-group");
    const group = groupId === undefined ? undefined : groups.get(`tag-group/${groupId}`);
    return compact({
      id: asString(row["id"]),
      name: asString(attributesOf(row)["name"]),
      group: group === undefined ? groupId : asString(attributesOf(group)["name"]) ?? groupId,
    });
  });
  const out = listEnvelope("tags", rows, payload, page, "0 tags", [
    "Run `klaviyo-axi tags get <id>` for one tag",
    "Run `klaviyo-axi tags create --name \"...\" --confirm` to add one",
  ]);
  return renderResult(out, json);
}

async function tagsGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi tags get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/tags/${encodeURIComponent(id)}`, {
    query: { include: "tag-group" },
  });
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no tag found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi tags list` to see tags",
    ]);
  }
  const groupId = relationshipId(row, "tag-group");
  const out = compact({
    tag: compact({
      id: asString(row["id"]),
      name: asString(attributesOf(row)["name"]),
    }),
    group: compact({
      id: groupId,
      name: tagGroupName(payload),
    }),
    help: [
      "Run `klaviyo-axi tags tagged <id>` to see where it is applied",
      "Run `klaviyo-axi tags delete <id> --confirm` to remove it everywhere",
    ],
  });
  return renderResult(out, json);
}

/** Fan out to the four relationship reads and summarize in one block. */
async function tagsTagged(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi tags tagged";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const out: Record<string, unknown> = { tag: id };
  for (const target of TAG_TARGETS) {
    const payload = await ctx.client.request(
      "GET",
      `/api/tags/${encodeURIComponent(id)}/relationships/${target.relationship}`,
    );
    const ids = asRecordArray(payload?.["data"])
      .map((entry) => asString(entry["id"]))
      .filter((entryId): entryId is string => entryId !== undefined);
    out[target.relationship] = compact({
      count: ids.length,
      ids: ids.slice(0, 5),
      more: ids.length > 5 ? `${ids.length - 5} more` : undefined,
    });
  }
  out["help"] = [
    "Run `klaviyo-axi tags apply <id> --list-ids ... --confirm` to apply to more targets",
    "Run `klaviyo-axi tags remove <id> --campaign-ids ... --confirm` to detach",
  ];
  return renderResult(out, json);
}

async function tagGroupsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi tags groups";
  const { values } = parseFlags(args, commandPath, GROUP_LIST_FLAGS);
  const page = clampPage(resolvePagination(values), TAG_GROUPS_PAGE_MAX);
  const nameContains = requireString(values, "name-contains", commandPath);
  const nameExact = requireString(values, "name-exact", commandPath);
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const filter = mergeFilters(
    rawFilter,
    andFilters([
      nameContains !== undefined ? filterContains("name", nameContains) : undefined,
      nameExact !== undefined ? filterEquals("name", nameExact) : undefined,
    ]),
  );
  const payload = await ctx.client.request("GET", "/api/tag-groups", {
    query: { ...paginationQuery(page), filter, sort: requireString(values, "sort", commandPath) },
  });
  const rows = resourceRows(payload).map((row) => {
    const attrs = attributesOf(row);
    const tagCount = relationshipIds(row, "tags").length;
    return compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      exclusive: attrs["exclusive"] === true ? true : undefined,
      default: attrs["default"] === true ? true : undefined,
      tag_count: tagCount > 0 ? tagCount : undefined,
    });
  });
  const out = listEnvelope("groups", rows, payload, page, "0 tag groups", [
    "Run `klaviyo-axi tags group tags <id>` to see tags in a group",
    "Run `klaviyo-axi tags group create --name \"...\" --confirm` to add one",
  ]);
  return renderResult(out, json);
}

async function tagGroupGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi tags group get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/tag-groups/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no tag group found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi tags groups` to see tag groups",
    ]);
  }
  const attrs = attributesOf(row);
  const tagCount = relationshipIds(row, "tags").length;
  const out = compact({
    group: compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      exclusive: attrs["exclusive"] === true ? true : false,
      default: attrs["default"] === true ? true : undefined,
      tag_count: tagCount > 0 ? tagCount : undefined,
    }),
    help: ["Run `klaviyo-axi tags group tags <id>` to list its tags"],
  });
  return renderResult(out, json);
}

async function tagGroupTags(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi tags group tags";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/tag-groups/${encodeURIComponent(id)}/tags`);
  const rows = resourceRows(payload).map((row) =>
    compact({ id: asString(row["id"]), name: asString(attributesOf(row)["name"]) }),
  );
  const page: ResolvedPagination = { pageSize: TAGS_PAGE_MAX };
  const out = listEnvelope("tags", rows, payload, page, "0 tags in this group", [
    "Run `klaviyo-axi tags update <id> --name \"...\" --confirm` to rename one",
  ]);
  return renderResult(out, json);
}

async function tagsCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi tags create";
  const { values } = parseFlags(args, commandPath, TAG_CREATE_FLAGS);
  const name = requireString(values, "name", commandPath);
  if (name === undefined) {
    throw new AxiError("tags create requires --name", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  const groupId = requireString(values, "group-id", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `create tag "${name}"`);

  const payload = await ctx.client.request("POST", "/api/tags", {
    body: {
      data: compact({
        type: "tag",
        attributes: { name },
        relationships:
          groupId === undefined
            ? undefined
            : { "tag-group": { data: { type: "tag-group", id: groupId } } },
      }),
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    name,
    help: [
      "Run `klaviyo-axi tags apply <id> --list-ids ... --confirm` to apply it",
      "Run `klaviyo-axi tags tagged <id>` to verify where it is applied",
    ],
  });
  return renderResult(out, json);
}

async function tagsUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi tags update";
  const { values, positionals } = parseFlags(args, commandPath, TAG_UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (name === undefined) {
    // Klaviyo's tag update body only documents attributes.name (no group move).
    throw new AxiError("tags update requires --name", "VALIDATION_ERROR", [
      "Klaviyo does not support moving a tag between groups on update",
    ]);
  }
  requireConfirm(values, commandPath, `rename tag ${id} to "${name}"`);

  const payload = await ctx.client.request("PATCH", `/api/tags/${encodeURIComponent(id)}`, {
    body: { data: { type: "tag", id, attributes: { name } } },
  });
  const row = asRecord(payload?.["data"]);
  const out = compact({
    updated: id,
    name: asString(attributesOf(row)["name"]) ?? name,
    help: ["Run `klaviyo-axi tags get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function tagsDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi tags delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(
    values,
    commandPath,
    `permanently delete tag ${id} (removes it from every campaign, flow, list, and segment it tags)`,
  );

  await ctx.client.request("DELETE", `/api/tags/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi tags list` to verify"],
  });
  return renderResult(out, json);
}

async function tagGroupCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi tags group create";
  const { values } = parseFlags(args, commandPath, GROUP_CREATE_FLAGS);
  const name = requireString(values, "name", commandPath);
  if (name === undefined) {
    throw new AxiError("tags group create requires --name", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  const exclusive = values["exclusive"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `create tag group "${name}"`);

  const payload = await ctx.client.request("POST", "/api/tag-groups", {
    body: {
      data: {
        type: "tag-group",
        attributes: compact({ name, exclusive: exclusive ? true : undefined }),
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    name,
    help: ["Run `klaviyo-axi tags create --group-id <id> --name \"...\" --confirm` to fill it"],
  });
  return renderResult(out, json);
}

async function tagGroupUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi tags group update";
  const { values, positionals } = parseFlags(args, commandPath, GROUP_UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (name === undefined) {
    throw new AxiError("tags group update requires --name", "VALIDATION_ERROR");
  }
  requireConfirm(values, commandPath, `rename tag group ${id} to "${name}"`);

  const payload = await ctx.client.request("PATCH", `/api/tag-groups/${encodeURIComponent(id)}`, {
    body: { data: { type: "tag-group", id, attributes: { name } } },
  });
  const row = asRecord(payload?.["data"]);
  const out = compact({
    updated: id,
    name: asString(attributesOf(row)["name"]) ?? name,
    help: ["Run `klaviyo-axi tags group get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function tagGroupDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi tags group delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(
    values,
    commandPath,
    `permanently delete tag group ${id} and every tag inside it (all tag associations are removed too)`,
  );

  await ctx.client.request("DELETE", `/api/tag-groups/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi tags groups` to verify"],
  });
  return renderResult(out, json);
}

async function tagTargetMutation(
  action: "apply" | "remove",
  args: string[],
  ctx: CommandContext,
): Promise<AxiRenderable> {
  const commandPath = `klaviyo-axi tags ${action}`;
  const { values, positionals } = parseFlags(args, commandPath, TARGET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const chosen = TAG_TARGETS.filter((target) => values[target.flag] !== undefined);
  if (chosen.length === 0) {
    throw new AxiError(
      `tags ${action} requires exactly one of --campaign-ids, --flow-ids, --list-ids, --segment-ids`,
      "VALIDATION_ERROR",
      [`Run \`${commandPath} --help\` for usage`],
    );
  }
  if (chosen.length > 1) {
    throw new AxiError(
      `tags ${action} accepts only one target flag per run (got: ${chosen.map((t) => `--${t.flag}`).join(", ")})`,
      "VALIDATION_ERROR",
      ["Run the command once per target type"],
    );
  }
  const target = chosen[0];
  if (target === undefined) {
    throw new AxiError(`tags ${action} could not resolve a target flag`, "VALIDATION_ERROR");
  }
  const targetIds = splitCsv(values[target.flag] as string | undefined);
  if (targetIds.length === 0) {
    throw new AxiError(`tags ${action} requires at least one id in --${target.flag}`, "VALIDATION_ERROR");
  }
  requireConfirm(
    values,
    commandPath,
    `${action === "apply" ? "apply" : "remove"} tag ${id} ${action === "apply" ? "to" : "from"} ${targetIds.length} ${target.label}`,
  );

  await ctx.client.request(
    action === "apply" ? "POST" : "DELETE",
    `/api/tags/${encodeURIComponent(id)}/relationships/${target.relationship}`,
    { body: { data: targetIds.map((targetId) => ({ type: target.type, id: targetId })) } },
  );
  const out = compact({
    result: `tag ${id} ${action === "apply" ? "applied to" : "removed from"} ${targetIds.length} ${target.label}`,
    help: [
      `Run \`klaviyo-axi tags tagged ${id}\` to verify`,
      "Tag association changes can take a few seconds to reflect",
    ],
  });
  return renderResult(out, json);
}
