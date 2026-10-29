import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  optionalInt,
  parseFlags,
  parseJsonArrayFlag,
  parseJsonObjectFlag,
  requireConfirm,
  requirePositional,
  requireString,
  type FlagDefinition,
  type FlagValues,
} from "../lib/args.js";
import { asBoolean, asNumber, asRecord, asRecordArray, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import { snippet } from "../lib/truncate.js";
import {
  attributesOf,
  listEnvelope,
  relationshipId,
  resourceRow,
  resourceRows,
  type ResolvedPagination,
} from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

export const BRAND_HELP = `klaviyo-axi brand - brand library (logos, colors, buttons, social, voice)

subcommand groups (each supports list, get <id>, create, update <id>, delete <id>;
writes require --confirm):
  brand logos             logo entries wrapping a library image
                          create: --image-id <id> [--name] [--alt-text] [--link-url]
                                  [--width <px>] [--height <px>]
  brand colors            named color groups (palettes)
                          create: --name <n> --colors '<json>[{"hex":"#fff","name":"..."}]'
  brand buttons           styled buttons (style/border/spacing/text JSON blocks)
                          create: --name <n> --style <json> --border <json> --spacing <json>
                                  --text <json> [--is-primary <true|false>]
  brand social-groups     groups of social links
                          create: --name <n> --social-links '<json>[{"platform":"custom","link_url":"https://..."}]'

account-scoped settings:
  brand email-defaults list | get <id> | update <id> [--body <json>] [--header <json>]
                                  [--footer <json>] [--brand-button-id <id>]
                                  [--brand-logo-id <id>] [--brand-social-group-id <id>]
                          id equals the account/company id
  brand voice get <id> | update <id> [--tone-descriptors <json>] [--language-patterns <json>]
                          descriptors: [{"name":"...","description":"..."}]; id = company id;
                          updates REPLACE the existing list

examples:
  klaviyo-axi brand logos list
  klaviyo-axi brand colors create --name "Primary" --colors '[{"hex":"#101010","name":"ink"}]' --confirm
  klaviyo-axi brand email-defaults list
  klaviyo-axi brand voice update <company-id> --tone-descriptors '[{"name":"warm","description":"Friendly"}]' --confirm`;

const BASE_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" } };

const LOGO_CREATE_FLAGS: Record<string, FlagDefinition> = {
  "image-id": { type: "string" },
  name: { type: "string" },
  "alt-text": { type: "string" },
  "link-url": { type: "string" },
  width: { type: "string" },
  height: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const COLOR_CREATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  colors: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const BUTTON_CREATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  style: { type: "string" },
  border: { type: "string" },
  spacing: { type: "string" },
  text: { type: "string" },
  "is-primary": { type: "string" },
  "preview-page-hex": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const SOCIAL_CREATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  "social-links": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const EMAIL_DEFAULTS_UPDATE_FLAGS: Record<string, FlagDefinition> = {
  body: { type: "string" },
  header: { type: "string" },
  footer: { type: "string" },
  "brand-button-id": { type: "string" },
  "brand-logo-id": { type: "string" },
  "brand-social-group-id": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const VOICE_UPDATE_FLAGS: Record<string, FlagDefinition> = {
  "tone-descriptors": { type: "string" },
  "language-patterns": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

/** Parse "true"/"false" flag text into a boolean (anything else fails loud). */
function flagBoolean(raw: string | undefined, flagName: string, commandPath: string): boolean | undefined {
  if (raw === undefined) return undefined;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new AxiError(`--${flagName} must be true or false, got: ${raw}`, "VALIDATION_ERROR", [
    `Run \`${commandPath} --help\` for usage`,
  ]);
}

export async function brandCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "logos":
      return brandGroup("logos", rest, ctx);
    case "colors":
      return brandGroup("colors", rest, ctx);
    case "buttons":
      return brandGroup("buttons", rest, ctx);
    case "social-groups":
      return brandGroup("social-groups", rest, ctx);
    case "email-defaults":
      return emailDefaults(rest, ctx);
    case "voice":
      return voice(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: BRAND_HELP };
    default:
      throw new AxiError(
        `unknown brand subcommand: ${sub} (valid: logos, colors, buttons, social-groups, email-defaults, voice)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi brand --help` to see subcommands"],
      );
  }
}

// ---------------------------------------------------------------------------
// Shared list/get/delete for the four brand-library resource groups
// ---------------------------------------------------------------------------

interface GroupSpec {
  label: string;
  path: string;
  type: string;
  createFlags: Record<string, FlagDefinition>;
  row: (row: Record<string, unknown>) => Record<string, unknown>;
  single: (row: Record<string, unknown>) => Record<string, unknown>;
  createBody: (values: FlagValues, commandPath: string) => Record<string, unknown>;
  updateBody: (values: FlagValues, commandPath: string) => Record<string, unknown>;
}

function requireCreateFlag(values: FlagValues, name: string, commandPath: string): string {
  const value = requireString(values, name, commandPath);
  if (value === undefined) {
    throw new AxiError(`--${name} is required`, "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  return value;
}

function logoAttributes(
  values: FlagValues,
  commandPath: string,
  withImage: boolean,
): {
  attributes: Record<string, unknown>;
  relationships?: Record<string, unknown>;
} {
  const name = requireString(values, "name", commandPath);
  const altText = requireString(values, "alt-text", commandPath);
  const linkUrl = requireString(values, "link-url", commandPath);
  const width = optionalInt(values, "width", { min: 1, max: 10000 });
  const height = optionalInt(values, "height", { min: 1, max: 10000 });
  const attributes = compact({ name, alt_text: altText, link_url: linkUrl, width, height });
  if (!withImage) return { attributes };
  const imageId = requireString(values, "image-id", commandPath);
  if (imageId === undefined) {
    throw new AxiError("brand logos create requires --image-id (from `klaviyo-axi images list`)", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  return {
    attributes,
    relationships: { image: { data: { type: "image", id: imageId } } },
  };
}

const GROUPS: Record<string, GroupSpec> = {
  logos: {
    label: "logos",
    path: "/api/brand-logos",
    type: "brand-logo",
    createFlags: LOGO_CREATE_FLAGS,
    row: (row) =>
      compact({
        id: asString(row["id"]),
        name: snippet(asString(attributesOf(row)["name"]), 32),
        image_id: relationshipId(row, "image"),
      }),
    single: (row) =>
      compact({
        id: asString(row["id"]),
        name: asString(attributesOf(row)["name"]),
        alt_text: asString(attributesOf(row)["alt_text"]),
        link_url: asString(attributesOf(row)["link_url"]),
        width: asNumber(attributesOf(row)["width"]),
        height: asNumber(attributesOf(row)["height"]),
        image_id: relationshipId(row, "image"),
      }),
    createBody: (values, commandPath) => {
      const { attributes, relationships } = logoAttributes(values, commandPath, true);
      return relationships === undefined
        ? { type: "brand-logo", attributes }
        : { type: "brand-logo", attributes, relationships };
    },
    updateBody: (values, commandPath) => ({ ...logoAttributes(values, commandPath, false).attributes }),
  },
  colors: {
    label: "colors",
    path: "/api/brand-colors",
    type: "brand-color",
    createFlags: COLOR_CREATE_FLAGS,
    row: (row) =>
      compact({
        id: asString(row["id"]),
        name: snippet(asString(attributesOf(row)["name"]), 32),
        colors: asRecordArray(attributesOf(row)["colors"]).map((color) =>
          compact({ hex: asString(color["hex"]), name: asString(color["name"]) }),
        ),
      }),
    single: (row) =>
      compact({
        id: asString(row["id"]),
        name: asString(attributesOf(row)["name"]),
        colors: asRecordArray(attributesOf(row)["colors"]).map((color) =>
          compact({ hex: asString(color["hex"]), name: asString(color["name"]) }),
        ),
      }),
    createBody: (values, commandPath) => {
      const name = requireCreateFlag(values, "name", commandPath);
      const colors = parseJsonArrayFlag(values, "colors") ?? [];
      return { type: "brand-color", attributes: { name, colors } };
    },
    updateBody: (values, commandPath) => {
      const name = requireString(values, "name", commandPath);
      const colors = parseJsonArrayFlag(values, "colors");
      return compact({ name, colors });
    },
  },
  buttons: {
    label: "buttons",
    path: "/api/brand-buttons",
    type: "brand-button",
    createFlags: BUTTON_CREATE_FLAGS,
    row: (row) =>
      compact({
        id: asString(row["id"]),
        name: snippet(asString(attributesOf(row)["name"]), 32),
        primary: asBoolean(attributesOf(row)["is_primary"]) === true ? "yes" : "no",
      }),
    single: (row) => {
      const attrs = attributesOf(row);
      return compact({
        id: asString(row["id"]),
        name: asString(attrs["name"]),
        is_primary: asBoolean(attrs["is_primary"]),
        style: asRecord(attrs["style"]),
        border: asRecord(attrs["border"]),
        spacing: asRecord(attrs["spacing"]),
        text: asRecord(attrs["text"]),
        preview_page_hex: asString(attrs["preview_page_hex"]),
      });
    },
    createBody: (values, commandPath) => {
      const name = requireString(values, "name", commandPath);
      const style = parseJsonObjectFlag(values, "style");
      const border = parseJsonObjectFlag(values, "border");
      const spacing = parseJsonObjectFlag(values, "spacing");
      const text = parseJsonObjectFlag(values, "text");
      const isPrimary = flagBoolean(
        values["is-primary"] as string | undefined,
        "is-primary",
        commandPath,
      );
      const previewPageHex = requireString(values, "preview-page-hex", commandPath);
      if (style === undefined || border === undefined || spacing === undefined || text === undefined) {
        throw new AxiError(
          "brand buttons create requires --style, --border, --spacing, and --text JSON blocks",
          "VALIDATION_ERROR",
          [
            'e.g. --style \'{"background_color":"#101010","border_radius":4,"box_shadow":"none"}\'',
            "See `klaviyo-axi brand buttons get <id>` for block shapes",
          ],
        );
      }
      return {
        type: "brand-button",
        attributes: compact({ name, style, border, spacing, text, is_primary: isPrimary, preview_page_hex: previewPageHex }),
      };
    },
    updateBody: (values, commandPath) => {
      const name = requireString(values, "name", commandPath);
      const style = parseJsonObjectFlag(values, "style");
      const border = parseJsonObjectFlag(values, "border");
      const spacing = parseJsonObjectFlag(values, "spacing");
      const text = parseJsonObjectFlag(values, "text");
      const isPrimary = flagBoolean(
        values["is-primary"] as string | undefined,
        "is-primary",
        commandPath,
      );
      const previewPageHex = requireString(values, "preview-page-hex", commandPath);
      return compact({ name, style, border, spacing, text, is_primary: isPrimary, preview_page_hex: previewPageHex });
    },
  },
  "social-groups": {
    label: "social-groups",
    path: "/api/brand-social-groups",
    type: "brand-social-group",
    createFlags: SOCIAL_CREATE_FLAGS,
    row: (row) =>
      compact({
        id: asString(row["id"]),
        name: snippet(asString(attributesOf(row)["name"]), 32),
        links: asRecordArray(attributesOf(row)["social_links"]).length,
      }),
    single: (row) =>
      compact({
        id: asString(row["id"]),
        name: asString(attributesOf(row)["name"]),
        social_links: asRecordArray(attributesOf(row)["social_links"]).map((link) =>
          compact({ platform: asString(link["platform"]), link_url: asString(link["link_url"]) }),
        ),
      }),
    createBody: (values, commandPath) => {
      const name = requireCreateFlag(values, "name", commandPath);
      const socialLinks = parseJsonArrayFlag(values, "social-links");
      if (socialLinks === undefined || socialLinks.length === 0) {
        throw new AxiError("brand social-groups create requires --social-links <json-array>", "VALIDATION_ERROR", [
          'e.g. --social-links \'[{"platform":"custom","link_url":"https://example.com"}]\'',
        ]);
      }
      return { type: "brand-social-group", attributes: { name, social_links: socialLinks } };
    },
    updateBody: (values, commandPath) => {
      const name = requireString(values, "name", commandPath);
      const socialLinks = parseJsonArrayFlag(values, "social-links");
      return compact({ name, social_links: socialLinks });
    },
  },
};

/** Update flags per group: create flags minus --image-id (logos) reuse the same set. */
function updateFlagsFor(group: GroupSpec): Record<string, FlagDefinition> {
  const flags: Record<string, FlagDefinition> = {};
  for (const [name, def] of Object.entries(group.createFlags)) {
    if (name === "image-id") continue;
    flags[name] = def;
  }
  return flags;
}

async function brandGroup(groupKey: string, args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const group = GROUPS[groupKey];
  if (group === undefined) {
    throw new AxiError(`unknown brand group: ${groupKey}`, "VALIDATION_ERROR");
  }
  const action = args[0];
  const rest = args.slice(1);
  switch (action) {
    case "list":
      return groupList(group, rest, ctx);
    case "get":
      return groupGet(group, rest, ctx);
    case "create":
      return groupCreate(group, rest, ctx);
    case "update":
      return groupUpdate(group, rest, ctx);
    case "delete":
      return groupDelete(group, rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: BRAND_HELP };
    default:
      throw new AxiError(
        `unknown brand ${group.label} subcommand: ${action} (valid: list, get, create, update, delete)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi brand --help` to see subcommands"],
      );
  }
}

async function groupList(group: GroupSpec, args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = `klaviyo-axi brand ${group.label} list`;
  const { values, positionals } = parseFlags(args, commandPath, BASE_FLAGS);
  forbidExtraPositionals(positionals, 0, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", group.path);
  const rows = resourceRows(payload).map(group.row);
  const page: ResolvedPagination = { pageSize: 100 };
  const out = listEnvelope(group.label, rows, payload, page, `0 brand ${group.label}`, [
    `Run \`klaviyo-axi brand ${group.label} get <id>\` for one`,
    `Run \`klaviyo-axi brand ${group.label} create ... --confirm\` to add one`,
  ]);
  return renderResult(out, json);
}

async function groupGet(group: GroupSpec, args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = `klaviyo-axi brand ${group.label} get`;
  const { values, positionals } = parseFlags(args, commandPath, BASE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `${group.path}/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no brand ${group.label.replace(/s$/, "")} found with id ${id}`, "NOT_FOUND", [
      `Run \`klaviyo-axi brand ${group.label} list\` to see ids`,
    ]);
  }
  const out = compact({
    [group.label.replace(/s$/, "")]: group.single(row),
    help: [
      `Run \`klaviyo-axi brand ${group.label} update <id> ... --confirm\` to change it`,
      `Run \`klaviyo-axi brand ${group.label} delete <id> --confirm\` to remove it`,
    ],
  });
  return renderResult(out, json);
}

async function groupCreate(group: GroupSpec, args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = `klaviyo-axi brand ${group.label} create`;
  const { values, positionals } = parseFlags(args, commandPath, group.createFlags);
  forbidExtraPositionals(positionals, 0, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const data = group.createBody(values, commandPath);
  requireConfirm(values, commandPath, `create brand ${group.label.replace(/s$/, "")} (${group.label})`);

  const payload = await ctx.client.request("POST", group.path, { body: { data } });
  const row = asRecord(payload?.["data"]);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    help: [
      `Run \`klaviyo-axi brand ${group.label} get <id>\` to verify`,
      "Run `klaviyo-axi brand email-defaults update <account-id> --brand-*-id <id> --confirm` to apply it to email defaults",
    ],
  });
  return renderResult(out, json);
}

async function groupUpdate(group: GroupSpec, args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = `klaviyo-axi brand ${group.label} update`;
  const { values, positionals } = parseFlags(args, commandPath, updateFlagsFor(group));
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const attributes = group.updateBody(values, commandPath);
  if (Object.keys(attributes).length === 0) {
    throw new AxiError(`brand ${group.label} update requires at least one field flag`, "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  requireConfirm(values, commandPath, `update brand ${group.label.replace(/s$/, "")} ${id}`);

  const payload = await ctx.client.request("PATCH", `${group.path}/${encodeURIComponent(id)}`, {
    body: { data: { type: group.type, id, attributes } },
  });
  const row = asRecord(payload?.["data"]);
  const out = compact({
    updated: asString(row?.["id"]) ?? id,
    help: [`Run \`klaviyo-axi brand ${group.label} get <id>\` to verify`],
  });
  return renderResult(out, json);
}

async function groupDelete(group: GroupSpec, args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = `klaviyo-axi brand ${group.label} delete`;
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete brand ${group.label.replace(/s$/, "")} ${id}`);

  await ctx.client.request("DELETE", `${group.path}/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: [`Run \`klaviyo-axi brand ${group.label} list\` to verify`],
  });
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// Email defaults (account-scoped) and brand voice
// ---------------------------------------------------------------------------

async function emailDefaults(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const action = args[0];
  const rest = args.slice(1);
  switch (action) {
    case "list":
      return emailDefaultsList(rest, ctx);
    case "get":
      return emailDefaultsGet(rest, ctx);
    case "update":
      return emailDefaultsUpdate(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: BRAND_HELP };
    default:
      throw new AxiError(
        `unknown brand email-defaults subcommand: ${action} (valid: list, get, update)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi brand --help` to see subcommands"],
      );
  }
}

function emailDefaultsRow(row: Record<string, unknown>): Record<string, unknown> {
  const rel = asRecord(row["relationships"]);
  const pick = (name: string): string | undefined =>
    asString(asRecord(asRecord(rel?.[name])?.["data"])?.["id"]);
  return compact({
    id: asString(row["id"]),
    brand_button_id: pick("brand-button"),
    brand_logo_id: pick("brand-logo"),
    brand_social_group_id: pick("brand-social-group"),
  });
}

async function emailDefaultsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi brand email-defaults list";
  const { values, positionals } = parseFlags(args, commandPath, BASE_FLAGS);
  forbidExtraPositionals(positionals, 0, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", "/api/brand-email-defaults");
  const rows = resourceRows(payload).map(emailDefaultsRow);
  const page: ResolvedPagination = { pageSize: 100 };
  const out = listEnvelope(
    "email_defaults",
    rows,
    payload,
    page,
    "0 brand email defaults (one row per account)",
    ["Run `klaviyo-axi brand email-defaults get <account-id>` for styling detail"],
  );
  return renderResult(out, json);
}

async function emailDefaultsGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi brand email-defaults get";
  const { values, positionals } = parseFlags(args, commandPath, BASE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/brand-email-defaults/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no brand email defaults found with id ${id} (id must equal the account id)`, "NOT_FOUND", [
      "Run `klaviyo-axi brand email-defaults list` or `klaviyo-axi account` for the id",
    ]);
  }
  const out = compact({
    email_defaults: compact({
      id: asString(row["id"]),
      body: asRecord(attributesOf(row)["body"]),
      header: asRecord(attributesOf(row)["header"]),
      footer: asRecord(attributesOf(row)["footer"]),
      ...emailDefaultsRow(row),
    }),
    help: [
      "Run `klaviyo-axi brand email-defaults update <id> --body <json> --confirm` to patch styling",
    ],
  });
  return renderResult(out, json);
}

async function emailDefaultsUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi brand email-defaults update";
  const { values, positionals } = parseFlags(args, commandPath, EMAIL_DEFAULTS_UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const body = parseJsonObjectFlag(values, "body");
  const header = parseJsonObjectFlag(values, "header");
  const footer = parseJsonObjectFlag(values, "footer");
  const brandButtonId = requireString(values, "brand-button-id", commandPath);
  const brandLogoId = requireString(values, "brand-logo-id", commandPath);
  const brandSocialGroupId = requireString(values, "brand-social-group-id", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const attributes = compact({ body, header, footer });
  const relationships = compact({
    "brand-button": brandButtonId !== undefined ? { data: { type: "brand-button", id: brandButtonId } } : undefined,
    "brand-logo": brandLogoId !== undefined ? { data: { type: "brand-logo", id: brandLogoId } } : undefined,
    "brand-social-group":
      brandSocialGroupId !== undefined
        ? { data: { type: "brand-social-group", id: brandSocialGroupId } }
        : undefined,
  });
  if (Object.keys(attributes).length === 0 && Object.keys(relationships).length === 0) {
    throw new AxiError("brand email-defaults update requires at least one --body/--header/--footer or --brand-*-id flag", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  requireConfirm(values, commandPath, `update brand email defaults for account ${id}`);

  const payload = await ctx.client.request("PATCH", `/api/brand-email-defaults/${encodeURIComponent(id)}`, {
    body: {
      data: compact({
        type: "brand-email-default",
        id,
        attributes,
        relationships: Object.keys(relationships).length > 0 ? relationships : undefined,
      }),
    },
  });
  const row = asRecord(payload?.["data"]);
  const out = compact({
    updated: asString(row?.["id"]) ?? id,
    help: ["Run `klaviyo-axi brand email-defaults get <id>` to verify"],
  });
  return renderResult(out, json);
}

function voiceRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  const descriptors = (key: string): unknown[] =>
    asRecordArray(attrs[key]).map((item) =>
      compact({
        name: asString(item["name"]),
        description: snippet(asString(item["description"]), 60),
        user_modified: asBoolean(item["user_modified"]),
      }),
    );
  return compact({
    id: asString(row["id"]),
    version: asString(attrs["version"]),
    tone_descriptors: descriptors("tone_descriptors"),
    language_patterns: descriptors("language_patterns"),
  });
}

async function voice(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const action = args[0];
  const rest = args.slice(1);
  switch (action) {
    case "get":
      return voiceGet(rest, ctx);
    case "update":
      return voiceUpdate(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: BRAND_HELP };
    default:
      throw new AxiError(
        `unknown brand voice subcommand: ${action} (valid: get, update)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi brand --help` to see subcommands"],
      );
  }
}

async function voiceGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi brand voice get";
  const { values, positionals } = parseFlags(args, commandPath, BASE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/brand-voice/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no brand voice found with id ${id} (id must be the company id)`, "NOT_FOUND", [
      "Run `klaviyo-axi account` for the company id",
    ]);
  }
  const out = compact({
    voice: voiceRow(row),
    help: [
      "Run `klaviyo-axi brand voice update <id> --tone-descriptors <json> --confirm` to change it",
    ],
  });
  return renderResult(out, json);
}

async function voiceUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi brand voice update";
  const { values, positionals } = parseFlags(args, commandPath, VOICE_UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const toneDescriptors = parseJsonArrayFlag(values, "tone-descriptors");
  const languagePatterns = parseJsonArrayFlag(values, "language-patterns");
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const attributes = compact({ tone_descriptors: toneDescriptors, language_patterns: languagePatterns });
  if (Object.keys(attributes).length === 0) {
    throw new AxiError(
      "brand voice update requires --tone-descriptors and/or --language-patterns (JSON arrays; they REPLACE the existing list)",
      "VALIDATION_ERROR",
      ['e.g. --tone-descriptors \'[{"name":"warm","description":"Friendly, welcoming"}]\''],
    );
  }
  requireConfirm(values, commandPath, `update brand voice for company ${id} (replaces existing lists)`);

  const payload = await ctx.client.request("PATCH", `/api/brand-voice/${encodeURIComponent(id)}`, {
    body: { data: { type: "brand-voice", id, attributes } },
  });
  const row = asRecord(payload?.["data"]);
  const out = compact({
    updated: asString(row?.["id"]) ?? id,
    help: ["Run `klaviyo-axi brand voice get <id>` to verify"],
  });
  return renderResult(out, json);
}
