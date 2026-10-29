import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  oneOf,
  parseFlags,
  parseJsonArrayFlag,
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
  resolvePagination,
  resourceRow,
  resourceRows,
  type ResolvedPagination,
} from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

export const TEMPLATES_HELP = `klaviyo-axi templates - manage email templates

subcommands (read):
  templates list                        browse templates (name/id filters)
  templates get <id>                    one template (html/text truncated; --full)
  templates universal list              browse universal content blocks
  templates universal get <id>          one block (definition truncated; --full)
  templates translations [--template-id <id> | --universal-content-id <id>]
  templates conversions list            template HTML -> drag-and-drop conversion jobs
  templates conversions get <id>

subcommands (write, require --confirm):
  templates create --name <n> --html <html> [--editor-type CODE|USER_DRAGGABLE|SYSTEM_DRAGGABLE]
                                             [--text <t>] [--definition <json>]
  templates update <id> [--name] [--html] [--text]
  templates delete <id>
  templates clone <id> [--name <n>]
  templates render --template-id <id> --context <json>     render with merge vars
  templates send-test --template-id <id> --email <e>       SENDS A REAL PREVIEW EMAIL
  templates universal create --name <n> --content <json>   (block definition)
  templates universal update <id> [--name] [--content <json>]
  templates universal delete <id>
  templates universal clone <id> [--name <n>]
  templates conversions create --template-id <id>
  templates translations create (--template-id | --universal-content-id) <id>
                    --source-locale en --target-locales es,fr --fallback-locale en
                    --channel email|sms|mobile_push|whatsapp|web
  templates translations update <id> [--source-locale] [--target-locales] [--fallback-locale] [--values <json>]
  templates translations delete <id>

common list flags:
${CURSOR_PAGINATION_HELP}
${QUERY_FLAGS_HELP}

examples:
  klaviyo-axi templates list --name-contains "welcome"
  klaviyo-axi templates get TEMPLATE_ID --full
  klaviyo-axi templates create --name "Smoke" --html "<p>hi</p>" --confirm
  klaviyo-axi templates send-test --template-id TEMPLATE_ID --email me@example.com --confirm`;

/** Klaviyo caps /api/templates at page[size] 10. */
const TEMPLATES_PAGE_MAX = 10;
const TRUNCATE_LIMIT = 400;

const EDITOR_TYPES = ["CODE", "USER_DRAGGABLE", "SYSTEM_DRAGGABLE"] as const;
const CHANNELS = ["email", "sms", "mobile_push", "whatsapp", "web"] as const;

function filterContains(field: string, value: string): string {
  return `contains(${field},${quoteFilterValue(value)})`;
}

function clampPage(page: ResolvedPagination, max: number): ResolvedPagination {
  return { ...page, pageSize: Math.min(page.pageSize, max) };
}

/** Truncate a text field unless --full was passed; counts toward the hint. */
function maybeTruncate(text: string | undefined, full: boolean): string | undefined {
  if (text === undefined) return undefined;
  return full ? text : truncateText(text, TRUNCATE_LIMIT).value;
}

function truncateJson(value: unknown, full: boolean): string | undefined {
  if (value === undefined) return undefined;
  const text = JSON.stringify(value);
  if (text === undefined) return undefined;
  return full ? text : truncateText(text, TRUNCATE_LIMIT).value;
}

const LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  "name-contains": { type: "string" },
  "name-exact": { type: "string" },
  ids: { type: "string" },
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = { full: { type: "boolean" }, json: { type: "boolean" } };

const UNIVERSAL_LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  "name-exact": { type: "string" },
  ids: { type: "string" },
  json: { type: "boolean" },
};

const UNIVERSAL_CREATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  content: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const UNIVERSAL_UPDATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  content: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const CLONE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const TRANSLATION_LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  "template-id": { type: "string" },
  "universal-content-id": { type: "string" },
  json: { type: "boolean" },
};

const TRANSLATION_CREATE_FLAGS: Record<string, FlagDefinition> = {
  "template-id": { type: "string" },
  "universal-content-id": { type: "string" },
  "source-locale": { type: "string" },
  "target-locales": { type: "string" },
  "fallback-locale": { type: "string" },
  channel: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const TRANSLATION_UPDATE_FLAGS: Record<string, FlagDefinition> = {
  "source-locale": { type: "string" },
  "target-locales": { type: "string" },
  "fallback-locale": { type: "string" },
  values: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const CREATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  html: { type: "string" },
  text: { type: "string" },
  amp: { type: "string" },
  definition: { type: "string" },
  "editor-type": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const UPDATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  html: { type: "string" },
  text: { type: "string" },
  amp: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const RENDER_FLAGS: Record<string, FlagDefinition> = {
  "template-id": { type: "string" },
  context: { type: "string" },
  full: { type: "boolean" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const SEND_TEST_FLAGS: Record<string, FlagDefinition> = {
  "template-id": { type: "string" },
  email: { type: "string" },
  context: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

const CONVERSION_CREATE_FLAGS: Record<string, FlagDefinition> = {
  "template-id": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

export async function templatesCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return templatesList(rest, ctx);
    case "get":
      return templatesGet(rest, ctx);
    case "universal":
      return universalDispatch(rest, ctx);
    case "translations":
      return translationsDispatch(rest, ctx);
    case "conversions":
      return conversionsDispatch(rest, ctx);
    case "create":
      return templatesCreate(rest, ctx);
    case "update":
      return templatesUpdate(rest, ctx);
    case "delete":
      return templatesDelete(rest, ctx);
    case "clone":
      return templatesClone(rest, ctx);
    case "render":
      return templatesRender(rest, ctx);
    case "send-test":
      return templatesSendTest(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: TEMPLATES_HELP };
    default:
      throw new AxiError(
        `unknown templates subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi templates --help` to see subcommands"],
      );
  }
}

async function universalDispatch(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return universalList(rest, ctx);
    case "get":
      return universalGet(rest, ctx);
    case "create":
      return universalCreate(rest, ctx);
    case "update":
      return universalUpdate(rest, ctx);
    case "delete":
      return universalDelete(rest, ctx);
    case "clone":
      return universalClone(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: TEMPLATES_HELP };
    default:
      throw new AxiError(
        `unknown templates universal subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi templates universal --help` to see subcommands"],
      );
  }
}

async function translationsDispatch(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return translationsList(rest, ctx);
    case "create":
      return translationsCreate(rest, ctx);
    case "update":
      return translationsUpdate(rest, ctx);
    case "delete":
      return translationsDelete(rest, ctx);
    case "--help":
    case "help":
      return { help_text: TEMPLATES_HELP };
    case undefined:
      return translationsList([], ctx);
    default:
      if (sub.startsWith("--")) {
        // Flags-only invocation: `templates translations --template-id <id>`
        return translationsList(args, ctx);
      }
      throw new AxiError(
        `unknown templates translations subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi templates translations --help` to see subcommands"],
      );
  }
}

async function conversionsDispatch(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return conversionsList(rest, ctx);
    case "get":
      return conversionsGet(rest, ctx);
    case "create":
      return conversionsCreate(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: TEMPLATES_HELP };
    default:
      throw new AxiError(
        `unknown templates conversions subcommand: ${sub}`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi templates conversions --help` to see subcommands"],
      );
  }
}

async function templatesList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates list";
  const { values } = parseFlags(args, commandPath, LIST_FLAGS);
  const page = clampPage(resolvePagination(values), TEMPLATES_PAGE_MAX);
  const nameContains = requireString(values, "name-contains", commandPath);
  const nameExact = requireString(values, "name-exact", commandPath);
  const ids = splitCsv(values["ids"] as string | undefined);
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const filter = mergeFilters(
    rawFilter,
    andFilters([
      nameContains !== undefined ? filterContains("name", nameContains) : undefined,
      nameExact !== undefined ? filterEquals("name", nameExact) : undefined,
      filterAny("id", ids),
    ]),
  );
  const payload = await ctx.client.request("GET", "/api/templates", {
    query: { ...paginationQuery(page), filter, sort: requireString(values, "sort", commandPath) },
  });
  const rows = resourceRows(payload).map((row) => {
    const attrs = attributesOf(row);
    return compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      editor_type: asString(attrs["editor_type"]),
      updated: asString(attrs["updated"]),
    });
  });
  const out = listEnvelope("templates", rows, payload, page, "0 templates", [
    "Run `klaviyo-axi templates get <id>` for one template",
    "Run `klaviyo-axi templates clone <id> --name \"...\" --confirm` to copy one",
  ]);
  return renderResult(out, json);
}

async function templatesGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const full = values["full"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/templates/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no template found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi templates list` to see templates",
    ]);
  }
  const attrs = attributesOf(row);
  const out = compact({
    template: compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      editor_type: asString(attrs["editor_type"]),
      created: asString(attrs["created"]),
      updated: asString(attrs["updated"]),
      html: maybeTruncate(asString(attrs["html"]), full),
      text: maybeTruncate(asString(attrs["text"]), full),
    }),
    help: [
      full ? undefined : "html/text truncated - rerun with --full for complete bodies",
      "Run `klaviyo-axi templates render --template-id <id> --context '{\"first_name\":\"Jane\"}' --confirm` to preview merge tags",
    ].filter((help): help is string => help !== undefined),
  });
  return renderResult(out, json);
}

async function universalList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates universal list";
  const { values } = parseFlags(args, commandPath, UNIVERSAL_LIST_FLAGS);
  const page = resolvePagination(values);
  const nameExact = requireString(values, "name-exact", commandPath);
  const ids = splitCsv(values["ids"] as string | undefined);
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  // Documented universal-content filters are id/name equals only - no contains.
  const filter = mergeFilters(
    rawFilter,
    andFilters([nameExact !== undefined ? filterEquals("name", nameExact) : undefined, filterAny("id", ids)]),
  );
  const payload = await ctx.client.request("GET", "/api/template-universal-content", {
    query: { ...paginationQuery(page), filter, sort: requireString(values, "sort", commandPath) },
  });
  const rows = resourceRows(payload).map((row) => {
    const attrs = attributesOf(row);
    return compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      updated: asString(attrs["updated"]),
    });
  });
  const out = listEnvelope("universal_content", rows, payload, page, "0 universal content blocks", [
    "Run `klaviyo-axi templates universal get <id>` for one block",
  ]);
  return renderResult(out, json);
}

async function universalGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates universal get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const full = values["full"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request(
    "GET",
    `/api/template-universal-content/${encodeURIComponent(id)}`,
  );
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no universal content found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi templates universal list` to see blocks",
    ]);
  }
  const attrs = attributesOf(row);
  const out = compact({
    universal_content: compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      created: asString(attrs["created"]),
      updated: asString(attrs["updated"]),
      definition: truncateJson(attrs["definition"], full),
    }),
    help: [
      full ? undefined : "definition truncated - rerun with --full for complete content",
    ].filter((help): help is string => help !== undefined),
  });
  return renderResult(out, json);
}

async function templatesCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates create";
  const { values } = parseFlags(args, commandPath, CREATE_FLAGS);
  const name = requireString(values, "name", commandPath);
  if (name === undefined) {
    throw new AxiError("templates create requires --name", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  const editorType = oneOf(values, "editor-type", EDITOR_TYPES) ?? "CODE";
  const html = requireString(values, "html", commandPath);
  const text = requireString(values, "text", commandPath);
  const amp = requireString(values, "amp", commandPath);
  const json = values["json"] === true;
  const definition = parseJsonObjectFlag(values, "definition");
  requireApiKey(ctx, commandPath);

  if (editorType === "SYSTEM_DRAGGABLE") {
    if (definition === undefined) {
      throw new AxiError(
        "SYSTEM_DRAGGABLE templates require --definition <json> (drag-and-drop template definition)",
        "VALIDATION_ERROR",
        ["Use --editor-type CODE with --html for plain HTML templates"],
      );
    }
    if (html !== undefined) {
      throw new AxiError("--html is not allowed with --editor-type SYSTEM_DRAGGABLE", "VALIDATION_ERROR");
    }
  } else if (html === undefined) {
    throw new AxiError(
      `templates create requires --html for editor type ${editorType}`,
      "VALIDATION_ERROR",
    );
  }
  requireConfirm(values, commandPath, `create template "${name}" (${editorType})`);

  const payload = await ctx.client.request("POST", "/api/templates", {
    body: {
      data: {
        type: "template",
        attributes: compact({ name, editor_type: editorType, html, text, amp, definition }),
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    name,
    editor_type: editorType,
    help: [
      "Run `klaviyo-axi templates get <id>` to inspect it",
      "Run `klaviyo-axi templates send-test --template-id <id> --email <e> --confirm` to send a preview",
    ],
  });
  return renderResult(out, json);
}

async function templatesUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates update";
  const { values, positionals } = parseFlags(args, commandPath, UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  const html = requireString(values, "html", commandPath);
  const text = requireString(values, "text", commandPath);
  const amp = requireString(values, "amp", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (name === undefined && html === undefined && text === undefined && amp === undefined) {
    throw new AxiError(
      "templates update requires at least one of --name, --html, --text, --amp",
      "VALIDATION_ERROR",
    );
  }
  requireConfirm(values, commandPath, `update template ${id}`);

  const payload = await ctx.client.request("PATCH", `/api/templates/${encodeURIComponent(id)}`, {
    body: { data: { type: "template", id, attributes: compact({ name, html, text, amp }) } },
  });
  const row = asRecord(payload?.["data"]);
  const out = compact({
    updated: id,
    name: asString(attributesOf(row)["name"]) ?? name,
    help: ["Run `klaviyo-axi templates get <id> --full` to verify"],
  });
  return renderResult(out, json);
}

async function templatesDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete template ${id}`);

  await ctx.client.request("DELETE", `/api/templates/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi templates list` to verify"],
  });
  return renderResult(out, json);
}

async function templatesClone(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates clone";
  const { values, positionals } = parseFlags(args, commandPath, CLONE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `clone template ${id}${name === undefined ? "" : ` as "${name}"`}`);

  const payload = await ctx.client.request("POST", "/api/template-clone", {
    body: { data: { type: "template", id, attributes: name === undefined ? {} : { name } } },
  });
  const row = resourceRow(payload);
  const out = compact({
    cloned: asString(row?.["id"]) ?? "ok",
    source: id,
    name: asString(attributesOf(row)["name"]) ?? name,
    help: ["Run `klaviyo-axi templates get <id>` to inspect the copy"],
  });
  return renderResult(out, json);
}

async function templatesRender(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates render";
  const { values } = parseFlags(args, commandPath, RENDER_FLAGS);
  const templateId = requireString(values, "template-id", commandPath);
  if (templateId === undefined) {
    throw new AxiError("templates render requires --template-id", "VALIDATION_ERROR");
  }
  const context = parseJsonObjectFlag(values, "context");
  if (context === undefined) {
    throw new AxiError("templates render requires --context <json>", "VALIDATION_ERROR", [
      `Example: --context '{"first_name":"Jane"}'`,
    ]);
  }
  const full = values["full"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `render template ${templateId} with the given context (no email is sent)`);

  const payload = await ctx.client.request("POST", "/api/template-render", {
    body: {
      data: { type: "template", id: templateId, attributes: { context } },
    },
  });
  const row = resourceRow(payload);
  const attrs = attributesOf(row);
  const out = compact({
    rendered: compact({
      id: asString(row?.["id"]),
      name: asString(attrs["name"]),
      html: maybeTruncate(asString(attrs["html"]), full),
      text: maybeTruncate(asString(attrs["text"]), full),
    }),
    help: [
      full ? undefined : "html/text truncated - rerun with --full for complete bodies",
    ].filter((help): help is string => help !== undefined),
  });
  return renderResult(out, json);
}

async function templatesSendTest(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates send-test";
  const { values } = parseFlags(args, commandPath, SEND_TEST_FLAGS);
  const templateId = requireString(values, "template-id", commandPath);
  if (templateId === undefined) {
    throw new AxiError("templates send-test requires --template-id", "VALIDATION_ERROR");
  }
  const email = requireString(values, "email", commandPath);
  if (email === undefined) {
    throw new AxiError("templates send-test requires --email", "VALIDATION_ERROR");
  }
  const context = parseJsonObjectFlag(values, "context");
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(
    values,
    commandPath,
    `send a REAL preview email of template ${templateId} to ${email} (a live message lands in that inbox)`,
  );

  const payload = await ctx.client.request("POST", "/api/template-preview-send-jobs", {
    body: {
      data: {
        type: "template-preview-send-job",
        attributes: compact({ recipients: [email], context }),
        relationships: { template: { data: { type: "template", id: templateId } } },
      },
    },
  });
  const row = resourceRow(payload);
  const attrs = attributesOf(row);
  const out = compact({
    sent: email,
    template: templateId,
    job: compact({
      id: asString(row?.["id"]),
      status: asString(attrs["status"]),
    }),
    help: ["Check the inbox at that address for the preview email"],
  });
  return renderResult(out, json);
}

async function universalCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates universal create";
  const { values } = parseFlags(args, commandPath, UNIVERSAL_CREATE_FLAGS);
  const name = requireString(values, "name", commandPath);
  if (name === undefined) {
    throw new AxiError("templates universal create requires --name", "VALIDATION_ERROR");
  }
  const definition = parseJsonObjectFlag(values, "content");
  if (definition === undefined) {
    throw new AxiError(
      "templates universal create requires --content <json> (a universal content block definition)",
      "VALIDATION_ERROR",
    );
  }
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `create universal content "${name}"`);

  const payload = await ctx.client.request("POST", "/api/template-universal-content", {
    body: {
      data: { type: "template-universal-content", attributes: { name, definition } },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    name,
    help: ["Run `klaviyo-axi templates universal get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function universalUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates universal update";
  const { values, positionals } = parseFlags(args, commandPath, UNIVERSAL_UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  const definition = parseJsonObjectFlag(values, "content");
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (name === undefined && definition === undefined) {
    throw new AxiError("templates universal update requires --name and/or --content", "VALIDATION_ERROR");
  }
  requireConfirm(
    values,
    commandPath,
    `update universal content ${id}${definition === undefined ? "" : " (--content replaces the whole definition)"}`,
  );

  const payload = await ctx.client.request(
    "PATCH",
    `/api/template-universal-content/${encodeURIComponent(id)}`,
    {
      body: {
        data: { type: "template-universal-content", id, attributes: compact({ name, definition }) },
      },
    },
  );
  const out = compact({
    updated: id,
    help: ["Run `klaviyo-axi templates universal get <id> --full` to verify"],
  });
  return renderResult(out, json);
}

async function universalDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates universal delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete universal content ${id}`);

  await ctx.client.request("DELETE", `/api/template-universal-content/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi templates universal list` to verify"],
  });
  return renderResult(out, json);
}

async function universalClone(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates universal clone";
  const { values, positionals } = parseFlags(args, commandPath, CLONE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `clone universal content ${id}`);

  const payload = await ctx.client.request("POST", "/api/template-universal-content-clone", {
    body: {
      data: {
        type: "template-universal-content",
        id,
        attributes: compact({ id, name }),
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    cloned: asString(row?.["id"]) ?? "ok",
    source: id,
    name: asString(attributesOf(row)["name"]) ?? name,
    help: ["Run `klaviyo-axi templates universal get <id>` to inspect the copy"],
  });
  return renderResult(out, json);
}

async function translationsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates translations";
  const { values } = parseFlags(args, commandPath, TRANSLATION_LIST_FLAGS);
  const page = resolvePagination(values);
  const templateId = requireString(values, "template-id", commandPath);
  const universalContentId = requireString(values, "universal-content-id", commandPath);
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (templateId !== undefined && universalContentId !== undefined) {
    throw new AxiError(
      "pass only one of --template-id or --universal-content-id",
      "VALIDATION_ERROR",
    );
  }

  // Documented filter fields: id, resource_type, channel, related_resource_id.
  const relatedId = templateId ?? universalContentId;
  const filter = mergeFilters(
    rawFilter,
    relatedId === undefined ? undefined : filterEquals("related_resource_id", relatedId),
  );
  const payload = await ctx.client.request("GET", "/api/translations", {
    query: { ...paginationQuery(page), filter, sort: requireString(values, "sort", commandPath) },
  });
  const rows = resourceRows(payload).map((row) => {
    const attrs = attributesOf(row);
    const targets = Array.isArray(attrs["target_locales"])
      ? (attrs["target_locales"] as unknown[]).join(",")
      : undefined;
    return compact({
      id: asString(row["id"]),
      source_locale: asString(attrs["source_locale"]),
      target_locales: targets,
      channel: asString(attrs["channel"]),
    });
  });
  const out = listEnvelope("translations", rows, payload, page, "0 translations", [
    "Run `klaviyo-axi templates translations update <id> --values <json> --confirm` to import translated strings",
  ]);
  return renderResult(out, json);
}

async function translationsCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates translations create";
  const { values } = parseFlags(args, commandPath, TRANSLATION_CREATE_FLAGS);
  const templateId = requireString(values, "template-id", commandPath);
  const universalContentId = requireString(values, "universal-content-id", commandPath);
  const sourceLocale = requireString(values, "source-locale", commandPath);
  const targetLocales = splitCsv(values["target-locales"] as string | undefined);
  const fallbackLocale = requireString(values, "fallback-locale", commandPath);
  const channel = oneOf(values, "channel", CHANNELS);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  if (templateId === undefined && universalContentId === undefined) {
    throw new AxiError(
      "translations create requires --template-id or --universal-content-id",
      "VALIDATION_ERROR",
    );
  }
  if (templateId !== undefined && universalContentId !== undefined) {
    throw new AxiError("pass only one of --template-id or --universal-content-id", "VALIDATION_ERROR");
  }
  if (sourceLocale === undefined || fallbackLocale === undefined || channel === undefined) {
    throw new AxiError(
      "translations create requires --source-locale, --fallback-locale, and --channel",
      "VALIDATION_ERROR",
    );
  }
  if (targetLocales.length === 0) {
    throw new AxiError("translations create requires --target-locales <locale,...>", "VALIDATION_ERROR");
  }
  const relationship =
    templateId !== undefined
      ? { template: { data: { type: "template", id: templateId } } }
      : {
          "template-universal-content": {
            data: { type: "template-universal-content", id: universalContentId },
          },
        };
  requireConfirm(
    values,
    commandPath,
    `create a ${channel} translation (${sourceLocale} -> ${targetLocales.join("/")})`,
  );

  const payload = await ctx.client.request("POST", "/api/translations", {
    body: {
      data: {
        type: "translation",
        attributes: {
          source_locale: sourceLocale,
          target_locales: targetLocales,
          fallback_locale: fallbackLocale,
          channel,
        },
        relationships: relationship,
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    source_locale: sourceLocale,
    target_locales: targetLocales,
    help: [
      "Run `klaviyo-axi templates translations --template-id <id>` to list translations",
    ],
  });
  return renderResult(out, json);
}

async function translationsUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates translations update";
  const { values, positionals } = parseFlags(args, commandPath, TRANSLATION_UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const sourceLocale = requireString(values, "source-locale", commandPath);
  const targetLocales = splitCsv(values["target-locales"] as string | undefined);
  const fallbackLocale = requireString(values, "fallback-locale", commandPath);
  const translationValues = parseJsonArrayFlag(values, "values");
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (
    sourceLocale === undefined &&
    targetLocales.length === 0 &&
    fallbackLocale === undefined &&
    translationValues === undefined
  ) {
    throw new AxiError(
      "translations update requires at least one of --source-locale, --target-locales, --fallback-locale, --values",
      "VALIDATION_ERROR",
    );
  }
  requireConfirm(values, commandPath, `update translation ${id}`);

  const payload = await ctx.client.request("PATCH", `/api/translations/${encodeURIComponent(id)}`, {
    body: {
      data: {
        type: "translation",
        id,
        attributes: compact({
          source_locale: sourceLocale,
          target_locales: targetLocales.length > 0 ? targetLocales : undefined,
          fallback_locale: fallbackLocale,
          values: translationValues,
        }),
      },
    },
  });
  const out = compact({
    updated: id,
    help: ["Run `klaviyo-axi templates translations` to verify"],
  });
  return renderResult(out, json);
}

async function translationsDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates translations delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `delete translation ${id}`);

  await ctx.client.request("DELETE", `/api/translations/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi templates translations` to verify"],
  });
  return renderResult(out, json);
}

async function conversionsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates conversions list";
  const { values } = parseFlags(args, commandPath, GET_FLAGS);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", "/api/template-conversion-jobs");
  const rows = resourceRows(payload).map((row) => {
    const attrs = attributesOf(row);
    return compact({
      id: asString(row["id"]),
      status: asString(attrs["status"]),
      created: asString(attrs["created_at"]),
    });
  });
  const page: ResolvedPagination = { pageSize: 20 };
  const out = listEnvelope("conversion_jobs", rows, payload, page, "0 conversion jobs", [
    "Run `klaviyo-axi templates conversions get <id>` for one job",
  ]);
  return renderResult(out, json);
}

async function conversionsGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates conversions get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request(
    "GET",
    `/api/template-conversion-jobs/${encodeURIComponent(id)}`,
  );
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no conversion job found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi templates conversions list` to see jobs",
    ]);
  }
  const attrs = attributesOf(row);
  const out = compact({
    conversion_job: compact({
      id: asString(row["id"]),
      status: asString(attrs["status"]),
      created: asString(attrs["created_at"]),
      completed: asString(attrs["completed_at"]),
      error: asString(attrs["error"]),
    }),
    help: ["Run `klaviyo-axi templates conversions list` for other jobs"],
  });
  return renderResult(out, json);
}

async function conversionsCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi templates conversions create";
  const { values } = parseFlags(args, commandPath, CONVERSION_CREATE_FLAGS);
  const templateId = requireString(values, "template-id", commandPath);
  if (templateId === undefined) {
    throw new AxiError("templates conversions create requires --template-id", "VALIDATION_ERROR");
  }
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(
    values,
    commandPath,
    `convert template ${templateId} from HTML to the drag-and-drop editor (async job)`,
  );

  const payload = await ctx.client.request("POST", "/api/template-conversion-jobs", {
    body: {
      data: {
        type: "template-conversion-job",
        relationships: { "source-template": { data: { type: "template", id: templateId } } },
      },
    },
  });
  const row = resourceRow(payload);
  const attrs = attributesOf(row);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    status: asString(attrs["status"]),
    help: [
      "Conversion is async - rerun `klaviyo-axi templates conversions list` in a moment to check status",
    ],
  });
  return renderResult(out, json);
}
