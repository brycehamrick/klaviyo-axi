import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  oneOf,
  parseFlags,
  parseJsonArrayFlag,
  requireConfirm,
  requirePositional,
  requireString,
  splitCsv,
  type FlagDefinition,
  type FlagValues,
} from "../lib/args.js";
import { asString, compact, isRecord } from "../lib/coerce.js";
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
  quoteFilterValue,
  relationshipId,
  relationshipIds,
  resolvePagination,
  resourceRow,
  resourceRows,
} from "../lib/jsonapi.js";
import { snippet, truncateText, truncationHint } from "../lib/truncate.js";
import type { CommandContext } from "../context.js";

// ---------------------------------------------------------------------------
// bulk job types (revision 2026-10-15)
// ---------------------------------------------------------------------------

interface JobTypeSpec {
  /** Collection endpoint; item endpoint is `${base}/{job-id}`. */
  base: string;
  /** JSON:API type of the job resource itself. */
  jobType: string;
  /** Attributes key carrying the member resources. */
  key: "items" | "categories" | "variants";
  /** JSON:API type of the member resources. */
  resourceType: string;
  mode: "create" | "update" | "delete";
}

const JOB_TYPES: Record<string, JobTypeSpec> = {
  "create-items": {
    base: "/api/catalog-item-bulk-create-jobs",
    jobType: "catalog-item-bulk-create-job",
    key: "items",
    resourceType: "catalog-item",
    mode: "create",
  },
  "update-items": {
    base: "/api/catalog-item-bulk-update-jobs",
    jobType: "catalog-item-bulk-update-job",
    key: "items",
    resourceType: "catalog-item",
    mode: "update",
  },
  "delete-items": {
    base: "/api/catalog-item-bulk-delete-jobs",
    jobType: "catalog-item-bulk-delete-job",
    key: "items",
    resourceType: "catalog-item",
    mode: "delete",
  },
  "create-categories": {
    base: "/api/catalog-category-bulk-create-jobs",
    jobType: "catalog-category-bulk-create-job",
    key: "categories",
    resourceType: "catalog-category",
    mode: "create",
  },
  "update-categories": {
    base: "/api/catalog-category-bulk-update-jobs",
    jobType: "catalog-category-bulk-update-job",
    key: "categories",
    resourceType: "catalog-category",
    mode: "update",
  },
  "delete-categories": {
    base: "/api/catalog-category-bulk-delete-jobs",
    jobType: "catalog-category-bulk-delete-job",
    key: "categories",
    resourceType: "catalog-category",
    mode: "delete",
  },
  "create-variants": {
    base: "/api/catalog-variant-bulk-create-jobs",
    jobType: "catalog-variant-bulk-create-job",
    key: "variants",
    resourceType: "catalog-variant",
    mode: "create",
  },
  "update-variants": {
    base: "/api/catalog-variant-bulk-update-jobs",
    jobType: "catalog-variant-bulk-update-job",
    key: "variants",
    resourceType: "catalog-variant",
    mode: "update",
  },
  "delete-variants": {
    base: "/api/catalog-variant-bulk-delete-jobs",
    jobType: "catalog-variant-bulk-delete-job",
    key: "variants",
    resourceType: "catalog-variant",
    mode: "delete",
  },
}

export const CATALOG_HELP = `klaviyo-axi catalog - catalog categories, items, variants, bulk jobs

subcommands (read):
  catalog categories                     browse categories (name/item filters)
  catalog category get <id>              one category
  catalog category items <id>            items in a category
  catalog items                          browse items (title/category/published filters)
  catalog item get <id>                  one item: description, price, categories
  catalog item categories <id>           categories on an item
  catalog item variants <id>             variants of an item
  catalog variants                       browse variants (item/sku filters)
  catalog variant get <id>               one variant: sku, price, inventory
  catalog jobs list --type <t>           bulk job history (optionally --status)
  catalog jobs get --type <t> <job-id>   one bulk job: status, counts, errors

subcommands (write, require --confirm):
  catalog category create --name <n> --external-id <x>
  catalog category update <id> --name <n>
  catalog category delete <id>
  catalog category items add <id> --item-ids a,b,c      append items
  catalog category items set <id> --item-ids a,b,c      replace items
  catalog category items remove <id> --item-ids a,b,c
  catalog item create --title <t> --external-id <x> --description <d> --url <u>
                      [--price <n>] [--published true|false] [--image-url <u>]
                      [--category-ids a,b,c]
  catalog item update <id> [--title] [--description] [--url] [--price]
                        [--published] [--image-url] [--category-ids]
  catalog item delete <id>
  catalog item categories add|set|remove <id> --category-ids a,b,c
  catalog variant create --item-id <id> --external-id <x> --title <t>
                         --description <d> --sku <s> --price <n>
                         --inventory <n> --url <u> [--published]
  catalog variant update <id> [--title] [--sku] [--price] [--inventory] ...
  catalog variant delete <id>
  catalog bulk <verb> --payload <json>   async bulk job; poll with jobs get
    verbs: create-items update-items delete-items (also --ids for deletes)
           create-categories update-categories delete-categories
           create-variants update-variants delete-variants

job types: ${Object.keys(JOB_TYPES).join(", ")}

common list flags:
${CURSOR_PAGINATION_HELP}
${QUERY_FLAGS_HELP}

examples:
  klaviyo-axi catalog items --title-contains Hoodie --published true
  klaviyo-axi catalog variants --item-id ITEM1 --limit 50
  klaviyo-axi catalog item create --title Hoodie --external-id h1 \\
    --description "A hoodie" --url https://example.com/p/h1 --confirm
  klaviyo-axi catalog bulk create-items --payload '[{"type":"catalog-item","attributes":{...}}]' --confirm
  klaviyo-axi catalog jobs get --type create-items JOB123`;

// ---------------------------------------------------------------------------
// flags
// ---------------------------------------------------------------------------

const CATEGORY_LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  ids: { type: "string" },
  "item-id": { type: "string" },
  "name-contains": { type: "string" },
  json: { type: "boolean" },
};

const ITEM_LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  ids: { type: "string" },
  "category-id": { type: "string" },
  "title-contains": { type: "string" },
  published: { type: "string" },
  json: { type: "boolean" },
};

const VARIANT_LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  ids: { type: "string" },
  "item-id": { type: "string" },
  sku: { type: "string" },
  "title-contains": { type: "string" },
  published: { type: "string" },
  json: { type: "boolean" },
};

const RELATED_LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" }, full: { type: "boolean" } };
const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

const CATEGORY_CREATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  "external-id": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const CATEGORY_UPDATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const CATEGORY_ITEMS_MUT_FLAGS: Record<string, FlagDefinition> = {
  "item-ids": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const ITEM_CREATE_FLAGS: Record<string, FlagDefinition> = {
  title: { type: "string" },
  description: { type: "string" },
  "external-id": { type: "string" },
  url: { type: "string" },
  price: { type: "string" },
  published: { type: "string" },
  "image-url": { type: "string" },
  "category-ids": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const ITEM_UPDATE_FLAGS: Record<string, FlagDefinition> = {
  ...ITEM_CREATE_FLAGS,
};

const ITEM_CATEGORIES_MUT_FLAGS: Record<string, FlagDefinition> = {
  "category-ids": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const VARIANT_CREATE_FLAGS: Record<string, FlagDefinition> = {
  "item-id": { type: "string" },
  title: { type: "string" },
  description: { type: "string" },
  "external-id": { type: "string" },
  sku: { type: "string" },
  price: { type: "string" },
  inventory: { type: "string" },
  url: { type: "string" },
  published: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const VARIANT_UPDATE_FLAGS: Record<string, FlagDefinition> = {
  title: { type: "string" },
  description: { type: "string" },
  sku: { type: "string" },
  price: { type: "string" },
  inventory: { type: "string" },
  url: { type: "string" },
  published: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const JOBS_LIST_FLAGS: Record<string, FlagDefinition> = {
  type: { type: "string" },
  status: { type: "string" },
  cursor: { type: "string" },
  json: { type: "boolean" },
};

const JOBS_GET_FLAGS: Record<string, FlagDefinition> = { type: { type: "string" }, json: { type: "boolean" } };

const BULK_FLAGS: Record<string, FlagDefinition> = {
  payload: { type: "string" },
  ids: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

// ---------------------------------------------------------------------------
// local helpers
// ---------------------------------------------------------------------------

function filterContains(field: string, value: string): string {
  return `contains(${field},${quoteFilterValue(value)})`;
}

function filterBooleanEquals(field: string, value: boolean): string {
  return `equals(${field},${value})`;
}

function optionalNumber(values: FlagValues, name: string, commandPath: string): number | undefined {
  const raw = requireString(values, name, commandPath);
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    throw new AxiError(`--${name} requires a number, got: ${raw}`, "VALIDATION_ERROR");
  }
  return n;
}

function optionalInteger(values: FlagValues, name: string, commandPath: string): number | undefined {
  const raw = requireString(values, name, commandPath);
  if (raw === undefined) return undefined;
  if (!/^-?\d+$/.test(raw.trim())) {
    throw new AxiError(`--${name} requires an integer, got: ${raw}`, "VALIDATION_ERROR");
  }
  return Number(raw.trim());
}

function optionalBool(values: FlagValues, name: string): boolean | undefined {
  const raw = values[name];
  if (raw === undefined) return undefined;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new AxiError(`--${name} must be true or false, got: ${raw}`, "VALIDATION_ERROR");
}

function categoryRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    name: asString(attrs["name"]),
    external_id: asString(attrs["external_id"]),
    updated: asString(attrs["updated"]),
  });
}

function itemRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    title: snippet(asString(attrs["title"]), 48),
    published: typeof attrs["published"] === "boolean" ? attrs["published"] : undefined,
    updated: asString(attrs["updated"]),
  });
}

function variantRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    title: snippet(asString(attrs["title"]), 48),
    sku: asString(attrs["sku"]),
    price: typeof attrs["price"] === "number" ? attrs["price"] : undefined,
  });
}

function jobRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    status: asString(attrs["status"]),
    total_count: typeof attrs["total_count"] === "number" ? attrs["total_count"] : undefined,
    completed_count: typeof attrs["completed_count"] === "number" ? attrs["completed_count"] : undefined,
    failed_count: typeof attrs["failed_count"] === "number" ? attrs["failed_count"] : undefined,
    created_at: asString(attrs["created_at"]),
  });
}

// ---------------------------------------------------------------------------
// dispatch
// ---------------------------------------------------------------------------

export async function catalogCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const group = args[0];
  const rest = args.slice(1);
  switch (group) {
    case "categories":
      return categoriesList(rest, ctx);
    case "items":
      return itemsList(rest, ctx);
    case "variants":
      return variantsList(rest, ctx);
    case "category":
      return categoryDispatch(rest, ctx);
    case "item":
      return itemDispatch(rest, ctx);
    case "variant":
      return variantDispatch(rest, ctx);
    case "jobs":
      return jobsDispatch(rest, ctx);
    case "bulk":
      return bulkDispatch(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: CATALOG_HELP };
    default:
      throw new AxiError(`unknown catalog subcommand: ${group}`, "VALIDATION_ERROR", [
        "Run `klaviyo-axi catalog --help` to see subcommands",
      ]);
  }
}

async function categoryDispatch(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const action = args[0];
  const rest = args.slice(1);
  switch (action) {
    case "get":
      return categoryGet(rest, ctx);
    case "items":
      return categoryItems(rest, ctx);
    case "create":
      return categoryCreate(rest, ctx);
    case "update":
      return categoryUpdate(rest, ctx);
    case "delete":
      return categoryDelete(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: CATALOG_HELP };
    default:
      throw new AxiError(`unknown catalog category subcommand: ${action}`, "VALIDATION_ERROR", [
        "Valid: get, items, create, update, delete",
      ]);
  }
}

async function itemDispatch(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const action = args[0];
  const rest = args.slice(1);
  switch (action) {
    case "get":
      return itemGet(rest, ctx);
    case "categories":
      return itemCategories(rest, ctx);
    case "variants":
      return itemVariants(rest, ctx);
    case "create":
      return itemCreate(rest, ctx);
    case "update":
      return itemUpdate(rest, ctx);
    case "delete":
      return itemDelete(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: CATALOG_HELP };
    default:
      throw new AxiError(`unknown catalog item subcommand: ${action}`, "VALIDATION_ERROR", [
        "Valid: get, categories, variants, create, update, delete",
      ]);
  }
}

async function variantDispatch(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const action = args[0];
  const rest = args.slice(1);
  switch (action) {
    case "get":
      return variantGet(rest, ctx);
    case "create":
      return variantCreate(rest, ctx);
    case "update":
      return variantUpdate(rest, ctx);
    case "delete":
      return variantDelete(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: CATALOG_HELP };
    default:
      throw new AxiError(`unknown catalog variant subcommand: ${action}`, "VALIDATION_ERROR", [
        "Valid: get, create, update, delete",
      ]);
  }
}

async function jobsDispatch(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const action = args[0];
  const rest = args.slice(1);
  switch (action) {
    case "list":
      return jobsList(rest, ctx);
    case "get":
      return jobsGet(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: CATALOG_HELP };
    default:
      throw new AxiError(`unknown catalog jobs subcommand: ${action}`, "VALIDATION_ERROR", [
        "Valid: list, get",
      ]);
  }
}

async function bulkDispatch(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const verb = args[0];
  const rest = args.slice(1);
  if (verb === undefined || verb === "--help" || verb === "help") {
    return { help_text: CATALOG_HELP };
  }
  const spec = JOB_TYPES[verb];
  if (spec === undefined) {
    throw new AxiError(`unknown catalog bulk verb: ${verb}`, "VALIDATION_ERROR", [
      `Valid: ${Object.keys(JOB_TYPES).join(", ")}`,
    ]);
  }
  return bulkSubmit(spec, verb, rest, ctx);
}

// ---------------------------------------------------------------------------
// reads: collection lists
// ---------------------------------------------------------------------------

async function categoriesList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog categories";
  const { values } = parseFlags(args, commandPath, CATEGORY_LIST_FLAGS);
  const page = resolvePagination(values);
  const ids = splitCsv(values["ids"] as string | undefined);
  const itemId = requireString(values, "item-id", commandPath);
  const nameContains = requireString(values, "name-contains", commandPath);
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const filter = mergeFilters(
    rawFilter,
    andFilters([
      filterAny("ids", ids),
      itemId !== undefined ? filterEquals("item.id", itemId) : undefined,
      nameContains !== undefined ? filterContains("name", nameContains) : undefined,
    ]),
  );
  const payload = await ctx.client.request("GET", "/api/catalog-categories", {
    query: {
      ...paginationQuery(page),
      filter,
      sort: requireString(values, "sort", commandPath),
    },
  });
  const rows = resourceRows(payload).map(categoryRow);
  const out = listEnvelope("categories", rows, payload, page, "0 catalog categories", [
    "Run `klaviyo-axi catalog category get <id>` for one category",
    "Run `klaviyo-axi catalog category create --name ... --external-id ... --confirm` to add one",
  ]);
  return renderResult(out, json);
}

async function itemsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog items";
  const { values } = parseFlags(args, commandPath, ITEM_LIST_FLAGS);
  const page = resolvePagination(values);
  const ids = splitCsv(values["ids"] as string | undefined);
  const categoryId = requireString(values, "category-id", commandPath);
  const titleContains = requireString(values, "title-contains", commandPath);
  const published = optionalBool(values, "published");
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const filter = mergeFilters(
    rawFilter,
    andFilters([
      filterAny("ids", ids),
      categoryId !== undefined ? filterEquals("category.id", categoryId) : undefined,
      titleContains !== undefined ? filterContains("title", titleContains) : undefined,
      published !== undefined ? filterBooleanEquals("published", published) : undefined,
    ]),
  );
  const payload = await ctx.client.request("GET", "/api/catalog-items", {
    query: {
      ...paginationQuery(page),
      filter,
      sort: requireString(values, "sort", commandPath),
      fields: requireString(values, "fields", commandPath),
      include: requireString(values, "include", commandPath),
    },
  });
  const rows = resourceRows(payload).map(itemRow);
  const out = listEnvelope("items", rows, payload, page, "0 catalog items", [
    "Run `klaviyo-axi catalog item get <id>` for one item",
    "Run `klaviyo-axi catalog item variants <id>` to see its variants",
  ]);
  return renderResult(out, json);
}

async function variantsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog variants";
  const { values } = parseFlags(args, commandPath, VARIANT_LIST_FLAGS);
  const page = resolvePagination(values);
  const ids = splitCsv(values["ids"] as string | undefined);
  const itemId = requireString(values, "item-id", commandPath);
  const sku = requireString(values, "sku", commandPath);
  const titleContains = requireString(values, "title-contains", commandPath);
  const published = optionalBool(values, "published");
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const filter = mergeFilters(
    rawFilter,
    andFilters([
      filterAny("ids", ids),
      itemId !== undefined ? filterEquals("item.id", itemId) : undefined,
      sku !== undefined ? filterEquals("sku", sku) : undefined,
      titleContains !== undefined ? filterContains("title", titleContains) : undefined,
      published !== undefined ? filterBooleanEquals("published", published) : undefined,
    ]),
  );
  const payload = await ctx.client.request("GET", "/api/catalog-variants", {
    query: {
      ...paginationQuery(page),
      filter,
      sort: requireString(values, "sort", commandPath),
    },
  });
  const rows = resourceRows(payload).map(variantRow);
  const out = listEnvelope("variants", rows, payload, page, "0 catalog variants", [
    "Run `klaviyo-axi catalog variant get <id>` for one variant",
    "Run `klaviyo-axi catalog variants --item-id <id>` to see an item's variants",
  ]);
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// reads: singletons and related collections
// ---------------------------------------------------------------------------

async function categoryGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog category get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/catalog-categories/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no catalog category found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi catalog categories` to browse",
    ]);
  }
  const attrs = attributesOf(row);
  const out = compact({
    category: compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      external_id: asString(attrs["external_id"]),
      updated: asString(attrs["updated"]),
    }),
    item_ids: relationshipIds(row, "items"),
    help: [
      "Run `klaviyo-axi catalog category items <id>` to browse its items",
      "Run `klaviyo-axi catalog category items add <id> --item-ids ... --confirm` to attach items",
    ],
  });
  return renderResult(out, json);
}

async function categoryItems(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const op = args[0];
  if (op === "add" || op === "set" || op === "remove") {
    return categoryItemsMutation(op, args.slice(1), ctx);
  }
  const commandPath = "klaviyo-axi catalog category items";
  const { values, positionals } = parseFlags(args, commandPath, RELATED_LIST_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const page = resolvePagination(values);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/catalog-categories/${encodeURIComponent(id)}/items`, {
    query: paginationQuery(page),
  });
  const rows = resourceRows(payload).map(itemRow);
  const out = listEnvelope("items", rows, payload, page, "0 items in this category", [
    "Run `klaviyo-axi catalog item get <id>` for one item",
    "Run `klaviyo-axi catalog category items add <id> --item-ids ... --confirm` to attach items",
  ]);
  return renderResult(out, json);
}

async function itemGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog item get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const full = values["full"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/catalog-items/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no catalog item found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi catalog items` to browse",
    ]);
  }
  const attrs = attributesOf(row);
  const description = asString(attrs["description"]);
  const shown = description === undefined || full ? description : truncateText(description, 400).value;
  const wasTruncated = description !== undefined && !full && description.length > 400;
  const out = compact({
    item: compact({
      id: asString(row["id"]),
      title: asString(attrs["title"]),
      description: shown,
      url: asString(attrs["url"]),
      price: typeof attrs["price"] === "number" ? attrs["price"] : undefined,
      published: typeof attrs["published"] === "boolean" ? attrs["published"] : undefined,
      external_id: asString(attrs["external_id"]),
      updated: asString(attrs["updated"]),
    }),
    category_ids: relationshipIds(row, "categories"),
    help: [
      ...truncationHint(wasTruncated ? 1 : 0),
      "Run `klaviyo-axi catalog item variants <id>` to see its variants",
      "Run `klaviyo-axi catalog item update <id> --title ... --confirm` to edit",
    ],
  });
  return renderResult(out, json);
}

async function itemCategories(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const op = args[0];
  if (op === "add" || op === "set" || op === "remove") {
    return itemCategoriesMutation(op, args.slice(1), ctx);
  }
  const commandPath = "klaviyo-axi catalog item categories";
  const { values, positionals } = parseFlags(args, commandPath, RELATED_LIST_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const page = resolvePagination(values);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/catalog-items/${encodeURIComponent(id)}/categories`, {
    query: paginationQuery(page),
  });
  const rows = resourceRows(payload).map(categoryRow);
  const out = listEnvelope("categories", rows, payload, page, "0 categories on this item", [
    "Run `klaviyo-axi catalog item categories add <id> --category-ids ... --confirm` to attach",
  ]);
  return renderResult(out, json);
}

async function itemVariants(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog item variants";
  const { values, positionals } = parseFlags(args, commandPath, RELATED_LIST_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const page = resolvePagination(values);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/catalog-items/${encodeURIComponent(id)}/variants`, {
    query: paginationQuery(page),
  });
  const rows = resourceRows(payload).map(variantRow);
  const out = listEnvelope("variants", rows, payload, page, "0 variants on this item", [
    "Run `klaviyo-axi catalog variant get <id>` for one variant",
  ]);
  return renderResult(out, json);
}

async function variantGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog variant get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const full = values["full"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/catalog-variants/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no catalog variant found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi catalog variants` to browse",
    ]);
  }
  const attrs = attributesOf(row);
  const description = asString(attrs["description"]);
  const shown = description === undefined || full ? description : truncateText(description, 400).value;
  const wasTruncated = description !== undefined && !full && description.length > 400;
  const out = compact({
    variant: compact({
      id: asString(row["id"]),
      title: asString(attrs["title"]),
      sku: asString(attrs["sku"]),
      price: typeof attrs["price"] === "number" ? attrs["price"] : undefined,
      inventory_quantity:
        typeof attrs["inventory_quantity"] === "number" ? attrs["inventory_quantity"] : undefined,
      url: asString(attrs["url"]),
      published: typeof attrs["published"] === "boolean" ? attrs["published"] : undefined,
      external_id: asString(attrs["external_id"]),
      description: shown,
      updated: asString(attrs["updated"]),
    }),
    item_id: relationshipId(row, "item"),
    help: [
      ...truncationHint(wasTruncated ? 1 : 0),
      "Run `klaviyo-axi catalog variant update <id> --price <n> --confirm` to edit",
    ],
  });
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// writes: categories
// ---------------------------------------------------------------------------

async function categoryCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog category create";
  const { values } = parseFlags(args, commandPath, CATEGORY_CREATE_FLAGS);
  const name = requireString(values, "name", commandPath);
  const externalId = requireString(values, "external-id", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const missing: string[] = [];
  if (name === undefined) missing.push("--name");
  if (externalId === undefined) missing.push("--external-id");
  if (missing.length > 0) {
    throw new AxiError(`catalog category create requires ${missing.join(" and ")}`, "VALIDATION_ERROR", [
      "Klaviyo requires both a name and an external_id for every category",
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  requireConfirm(values, commandPath, `create catalog category "${name}" (external_id ${externalId})`);

  const payload = await ctx.client.request("POST", "/api/catalog-categories", {
    body: {
      data: {
        type: "catalog-category",
        attributes: { external_id: externalId, name },
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    name,
    external_id: externalId,
    help: [
      "Run `klaviyo-axi catalog category items add <id> --item-ids ... --confirm` to attach items",
      "Run `klaviyo-axi catalog categories` to verify",
    ],
  });
  return renderResult(out, json);
}

async function categoryUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog category update";
  const { values, positionals } = parseFlags(args, commandPath, CATEGORY_UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (name === undefined) {
    throw new AxiError("catalog category update requires --name (the only updatable field)", "VALIDATION_ERROR");
  }
  requireConfirm(values, commandPath, `rename catalog category ${id} to "${name}"`);

  const payload = await ctx.client.request("PATCH", `/api/catalog-categories/${encodeURIComponent(id)}`, {
    body: { data: { type: "catalog-category", id, attributes: { name } } },
  });
  const row = resourceRow(payload);
  const out = compact({
    updated: id,
    name: asString(attributesOf(row)["name"]) ?? name,
    help: ["Run `klaviyo-axi catalog category get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function categoryDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog category delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete catalog category ${id} (items are NOT deleted)`);

  await ctx.client.request("DELETE", `/api/catalog-categories/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi catalog categories` to verify"],
  });
  return renderResult(out, json);
}

async function categoryItemsMutation(
  action: "add" | "set" | "remove",
  args: string[],
  ctx: CommandContext,
): Promise<AxiRenderable> {
  const commandPath = `klaviyo-axi catalog category items ${action}`;
  const { values, positionals } = parseFlags(args, commandPath, CATEGORY_ITEMS_MUT_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  const itemIds = splitCsv(values["item-ids"] as string | undefined);
  requireApiKey(ctx, commandPath);
  if (itemIds.length === 0) {
    throw new AxiError(`catalog category items ${action} requires --item-ids <id,...>`, "VALIDATION_ERROR", [
      "Find item ids with `klaviyo-axi catalog items`",
    ]);
  }
  requireConfirm(
    values,
    commandPath,
    `${action === "set" ? "replace items of" : action} ${itemIds.length} item${itemIds.length > 1 ? "s" : ""} ${action === "add" ? "to" : action === "remove" ? "from" : "on"} category ${id}`,
  );

  await ctx.client.request(
    action === "add" ? "POST" : action === "set" ? "PATCH" : "DELETE",
    `/api/catalog-categories/${encodeURIComponent(id)}/relationships/items`,
    { body: { data: itemIds.map((itemId) => ({ type: "catalog-item", id: itemId })) } },
  );
  const out = compact({
    result: `${itemIds.length} item${itemIds.length > 1 ? "s" : ""} ${action === "add" ? "added to" : action === "set" ? "set on" : "removed from"} category ${id}`,
    help: ["Run `klaviyo-axi catalog category items <id>` to verify"],
  });
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// writes: items
// ---------------------------------------------------------------------------

function itemCreateUpdateBody(
  values: FlagValues,
  commandPath: string,
  opts: { id?: string },
): Record<string, unknown> {
  const title = requireString(values, "title", commandPath);
  const description = requireString(values, "description", commandPath);
  const externalId = requireString(values, "external-id", commandPath);
  const url = requireString(values, "url", commandPath);
  const price = optionalNumber(values, "price", commandPath);
  const published = optionalBool(values, "published");
  const imageUrl = requireString(values, "image-url", commandPath);
  const categoryIds = splitCsv(values["category-ids"] as string | undefined);

  const attributes = compact({
    ...(opts.id === undefined
      ? {
          title,
          description,
          external_id: externalId,
          url,
        }
      : {
          title,
          description,
          url,
        }),
    price,
    published,
    image_full_url: imageUrl,
  });

  if (opts.id !== undefined && Object.keys(attributes).length === 0 && categoryIds.length === 0) {
    throw new AxiError("catalog item update requires at least one field flag or --category-ids", "VALIDATION_ERROR", [
      "Fields: --title --description --url --price --published --image-url --category-ids",
    ]);
  }

  return {
    data: compact({
      type: "catalog-item",
      id: opts.id,
      attributes,
      relationships:
        categoryIds.length > 0
          ? { categories: { data: categoryIds.map((cid) => ({ type: "catalog-category", id: cid })) } }
          : undefined,
    }),
  };
}

async function itemCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog item create";
  const { values } = parseFlags(args, commandPath, ITEM_CREATE_FLAGS);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const title = requireString(values, "title", commandPath);
  const description = requireString(values, "description", commandPath);
  const externalId = requireString(values, "external-id", commandPath);
  const url = requireString(values, "url", commandPath);
  const missing: string[] = [];
  if (title === undefined) missing.push("--title");
  if (description === undefined) missing.push("--description");
  if (externalId === undefined) missing.push("--external-id");
  if (url === undefined) missing.push("--url");
  if (missing.length > 0) {
    throw new AxiError(`catalog item create requires ${missing.join(", ")}`, "VALIDATION_ERROR", [
      "Klaviyo requires title, description, external_id and url on every item",
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  const categoryIds = splitCsv(values["category-ids"] as string | undefined);
  requireConfirm(
    values,
    commandPath,
    `create catalog item "${title}" with ${categoryIds.length > 0 ? `${categoryIds.length} categor${categoryIds.length > 1 ? "ies" : "y"} and ` : ""}${values["published"] === "true" ? "published=true (live in recommendations)" : "published unset"}`,
  );

  const body = itemCreateUpdateBody(values, commandPath, {});
  const payload = await ctx.client.request("POST", "/api/catalog-items", { body });
  const row = resourceRow(payload);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    title,
    help: [
      "Run `klaviyo-axi catalog item variants <id>` to attach variants (every item needs at least one)",
      "Run `klaviyo-axi catalog item get <id>` to verify",
    ],
  });
  return renderResult(out, json);
}

async function itemUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog item update";
  const { values, positionals } = parseFlags(args, commandPath, ITEM_UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const body = itemCreateUpdateBody(values, commandPath, { id });
  requireConfirm(values, commandPath, `update catalog item ${id}`);

  const payload = await ctx.client.request("PATCH", `/api/catalog-items/${encodeURIComponent(id)}`, { body });
  const row = resourceRow(payload);
  const out = compact({
    updated: id,
    title: asString(attributesOf(row)["title"]),
    help: ["Run `klaviyo-axi catalog item get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function itemDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog item delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete catalog item ${id} and detach its variants`);

  await ctx.client.request("DELETE", `/api/catalog-items/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi catalog items` to verify"],
  });
  return renderResult(out, json);
}

async function itemCategoriesMutation(
  action: "add" | "set" | "remove",
  args: string[],
  ctx: CommandContext,
): Promise<AxiRenderable> {
  const commandPath = `klaviyo-axi catalog item categories ${action}`;
  const { values, positionals } = parseFlags(args, commandPath, ITEM_CATEGORIES_MUT_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  const categoryIds = splitCsv(values["category-ids"] as string | undefined);
  requireApiKey(ctx, commandPath);
  if (categoryIds.length === 0) {
    throw new AxiError(`catalog item categories ${action} requires --category-ids <id,...>`, "VALIDATION_ERROR", [
      "Find category ids with `klaviyo-axi catalog categories`",
    ]);
  }
  requireConfirm(
    values,
    commandPath,
    `${action} ${categoryIds.length} categor${categoryIds.length > 1 ? "ies" : "y"} ${action === "add" ? "on" : action === "remove" ? "from" : "for"} item ${id}`,
  );

  await ctx.client.request(
    action === "add" ? "POST" : action === "set" ? "PATCH" : "DELETE",
    `/api/catalog-items/${encodeURIComponent(id)}/relationships/categories`,
    { body: { data: categoryIds.map((cid) => ({ type: "catalog-category", id: cid })) } },
  );
  const out = compact({
    result: `${categoryIds.length} categor${categoryIds.length > 1 ? "ies" : "y"} ${action === "add" ? "added to" : action === "set" ? "set on" : "removed from"} item ${id}`,
    help: ["Run `klaviyo-axi catalog item categories <id>` to verify"],
  });
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// writes: variants
// ---------------------------------------------------------------------------

async function variantCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog variant create";
  const { values } = parseFlags(args, commandPath, VARIANT_CREATE_FLAGS);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const itemId = requireString(values, "item-id", commandPath);
  const title = requireString(values, "title", commandPath);
  const description = requireString(values, "description", commandPath);
  const externalId = requireString(values, "external-id", commandPath);
  const sku = requireString(values, "sku", commandPath);
  const price = optionalNumber(values, "price", commandPath);
  const inventory = optionalNumber(values, "inventory", commandPath);
  const url = requireString(values, "url", commandPath);
  const missing: string[] = [];
  if (itemId === undefined) missing.push("--item-id");
  if (title === undefined) missing.push("--title");
  if (description === undefined) missing.push("--description");
  if (externalId === undefined) missing.push("--external-id");
  if (sku === undefined) missing.push("--sku");
  if (price === undefined) missing.push("--price");
  if (inventory === undefined) missing.push("--inventory");
  if (url === undefined) missing.push("--url");
  if (missing.length > 0) {
    throw new AxiError(`catalog variant create requires ${missing.join(", ")}`, "VALIDATION_ERROR", [
      "Klaviyo requires item, external_id, title, description, sku, inventory_quantity, price and url on every variant",
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  requireConfirm(
    values,
    commandPath,
    `create catalog variant "${title}" (sku ${sku}) on item ${itemId}`,
  );

  const payload = await ctx.client.request("POST", "/api/catalog-variants", {
    body: {
      data: {
        type: "catalog-variant",
        attributes: compact({
          external_id: externalId,
          title,
          description,
          sku,
          inventory_quantity: inventory,
          price,
          url,
          published: optionalBool(values, "published"),
        }),
        relationships: { item: { data: { type: "catalog-item", id: itemId } } },
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    title,
    sku,
    item: itemId,
    help: ["Run `klaviyo-axi catalog variant get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function variantUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog variant update";
  const { values, positionals } = parseFlags(args, commandPath, VARIANT_UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const title = requireString(values, "title", commandPath);
  const description = requireString(values, "description", commandPath);
  const sku = requireString(values, "sku", commandPath);
  const price = optionalNumber(values, "price", commandPath);
  const inventory = optionalNumber(values, "inventory", commandPath);
  const url = requireString(values, "url", commandPath);
  const published = optionalBool(values, "published");
  const attributes = compact({ title, description, sku, inventory_quantity: inventory, price, url, published });
  if (Object.keys(attributes).length === 0) {
    throw new AxiError("catalog variant update requires at least one field flag", "VALIDATION_ERROR", [
      "Fields: --title --description --sku --price --inventory --url --published",
    ]);
  }
  requireConfirm(values, commandPath, `update catalog variant ${id}`);

  const payload = await ctx.client.request("PATCH", `/api/catalog-variants/${encodeURIComponent(id)}`, {
    body: { data: { type: "catalog-variant", id, attributes } },
  });
  const out = compact({
    updated: id,
    help: ["Run `klaviyo-axi catalog variant get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function variantDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog variant delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete catalog variant ${id}`);

  await ctx.client.request("DELETE", `/api/catalog-variants/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi catalog variants` to verify"],
  });
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// bulk jobs
// ---------------------------------------------------------------------------

function normalizeBulkEntries(
  spec: JobTypeSpec,
  values: FlagValues,
  commandPath: string,
): unknown[] {
  const payload = parseJsonArrayFlag(values, "payload");
  const ids = splitCsv(values["ids"] as string | undefined);

  if (spec.mode === "delete") {
    const source: unknown[] = payload ?? ids.map((id) => ({ type: spec.resourceType, id }));
    if (source.length === 0) {
      throw new AxiError(`${commandPath} requires --payload <json> or --ids <id,...>`, "VALIDATION_ERROR", [
        `Example: ${commandPath} --ids ${spec.resourceType === "catalog-item" ? "ITEM1,ITEM2" : "ID1,ID2"} --confirm`,
      ]);
    }
    return source.map((entry) => {
      if (!isRecord(entry) || asString(entry["id"]) === undefined) {
        throw new AxiError(
          "delete payloads need resource objects like {\"type\":\"" + spec.resourceType + "\",\"id\":\"...\"}",
          "VALIDATION_ERROR",
        );
      }
      return { type: asString(entry["type"]) ?? spec.resourceType, id: asString(entry["id"]) };
    });
  }

  if (ids.length > 0) {
    throw new AxiError("--ids only applies to delete jobs; create/update jobs need full resources", "VALIDATION_ERROR", [
      `Pass --payload '[{"type":"${spec.resourceType}","attributes":{...}}]' instead`,
    ]);
  }
  if (payload === undefined || payload.length === 0) {
    throw new AxiError(`${commandPath} requires --payload <json array of ${spec.resourceType} resources>`, "VALIDATION_ERROR", [
      `Example: --payload '[{"type":"${spec.resourceType}","attributes":{...}}]'`,
    ]);
  }
  return payload.map((entry) => {
    if (!isRecord(entry)) {
      throw new AxiError("--payload entries must be JSON:API resource objects", "VALIDATION_ERROR");
    }
    if (!isRecord(entry["attributes"])) {
      throw new AxiError("--payload entries require an attributes object", "VALIDATION_ERROR", [
        `Shape: {"type":"${spec.resourceType}","attributes":{...}}`,
      ]);
    }
    if (spec.mode === "update" && asString(entry["id"]) === undefined) {
      throw new AxiError("update job --payload entries require an id", "VALIDATION_ERROR");
    }
    return { ...entry, type: asString(entry["type"]) ?? spec.resourceType };
  });
}

async function bulkSubmit(
  spec: JobTypeSpec,
  verb: string,
  args: string[],
  ctx: CommandContext,
): Promise<AxiRenderable> {
  const commandPath = `klaviyo-axi catalog bulk ${verb}`;
  const { values } = parseFlags(args, commandPath, BULK_FLAGS);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const entries = normalizeBulkEntries(spec, values, commandPath);
  requireConfirm(
    values,
    commandPath,
    `submit an async job to ${spec.mode} ${entries.length} ${spec.key} in your live Klaviyo catalog`,
  );

  const payload = await ctx.client.request("POST", spec.base, {
    body: { data: { type: spec.jobType, attributes: { [spec.key]: { data: entries } } } },
  });
  const row = resourceRow(payload);
  const jobId = asString(row?.["id"]);
  const out = compact({
    job: jobId ?? "submitted",
    status: asString(attributesOf(row)["status"]) ?? "queued",
    total_count: entries.length,
    help: [
      jobId !== undefined
        ? `Poll: klaviyo-axi catalog jobs get --type ${verb} ${jobId}`
        : "Bulk jobs are async; list them with `klaviyo-axi catalog jobs list --type " + verb + "`",
    ],
  });
  return renderResult(out, json);
}

async function jobsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog jobs list";
  const { values } = parseFlags(args, commandPath, JOBS_LIST_FLAGS);
  const type = oneOf(values, "type", Object.keys(JOB_TYPES));
  if (type === undefined) {
    throw new AxiError("catalog jobs list requires --type <job-type>", "VALIDATION_ERROR", [
      `Valid types: ${Object.keys(JOB_TYPES).join(", ")}`,
    ]);
  }
  const status = oneOf(values, "status", ["queued", "processing", "complete", "cancelled"]);
  const cursor = typeof values["cursor"] === "string" ? (values["cursor"] as string) : undefined;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const spec = JOB_TYPES[type]!;
  const payload = await ctx.client.request("GET", spec.base, {
    query: {
      filter: status !== undefined ? filterEquals("status", status) : undefined,
      "page[cursor]": cursor,
    },
  });
  const rows = resourceRows(payload).map(jobRow);
  const out = listEnvelope("jobs", rows, payload, { pageSize: 100 }, "0 bulk jobs", [
    `Run \`klaviyo-axi catalog jobs get --type ${type} <job-id>\` for counts and errors`,
  ]);
  return renderResult(out, json);
}

async function jobsGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi catalog jobs get";
  const { values, positionals } = parseFlags(args, commandPath, JOBS_GET_FLAGS);
  const type = oneOf(values, "type", Object.keys(JOB_TYPES));
  if (type === undefined) {
    throw new AxiError("catalog jobs get requires --type <job-type>", "VALIDATION_ERROR", [
      `Valid types: ${Object.keys(JOB_TYPES).join(", ")}`,
    ]);
  }
  const jobId = requirePositional(positionals, 0, "job-id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const spec = JOB_TYPES[type]!;
  const payload = await ctx.client.request("GET", `${spec.base}/${encodeURIComponent(jobId)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no ${type} job found with id ${jobId}`, "NOT_FOUND", [
      `Run \`klaviyo-axi catalog jobs list --type ${type}\` to browse jobs`,
    ]);
  }
  const attrs = attributesOf(row);
  const errors = Array.isArray(attrs["errors"])
    ? attrs["errors"].filter((e): e is Record<string, unknown> => isRecord(e))
    : [];
  const out = compact({
    job: compact({
      id: asString(row["id"]),
      status: asString(attrs["status"]),
      total_count: typeof attrs["total_count"] === "number" ? attrs["total_count"] : undefined,
      completed_count: typeof attrs["completed_count"] === "number" ? attrs["completed_count"] : undefined,
      failed_count: typeof attrs["failed_count"] === "number" ? attrs["failed_count"] : undefined,
      created_at: asString(attrs["created_at"]),
      completed_at: asString(attrs["completed_at"]),
      expires_at: asString(attrs["expires_at"]),
    }),
    errors:
      errors.length === 0
        ? undefined
        : errors
            .map((e) => asString(e["detail"]))
            .filter((d): d is string => d !== undefined)
            .slice(0, 3),
    help: [
      "Job status values: queued, processing, complete, cancelled",
      "Rerun this command to poll until status is complete",
    ],
  });
  return renderResult(out, json);
}
