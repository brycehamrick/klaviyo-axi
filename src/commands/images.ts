import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  parseFlags,
  requireConfirm,
  requirePositional,
  requireString,
  type FlagDefinition,
} from "../lib/args.js";
import { asBoolean, asNumber, asRecord, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import { snippet } from "../lib/truncate.js";
import {
  attributesOf,
  CURSOR_PAGINATION_HELP,
  listEnvelope,
  paginationQuery,
  PAGINATION_FLAGS,
  QUERY_FLAGS,
  QUERY_FLAGS_HELP,
  resolvePagination,
  resourceRow,
  resourceRows,
} from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

export const IMAGES_HELP = `klaviyo-axi images - image library (asset) management

subcommands (read):
  images list                     browse the image library
  images get <id>                 one image: name, url, format, size, hidden

subcommands (write, require --confirm):
  images upload-url --url <u> [--name <n>] [--hidden <true|false>]
                                  import an image from a URL into the library
  images update <id> [--name <n>] [--hidden <true|false>]
                                  rename or (un)hide an image

common list flags:
${CURSOR_PAGINATION_HELP}
${QUERY_FLAGS_HELP}

note: uploading an image FILE (multipart/form-data to /api/image-upload) is not
supported by this CLI - use the Klaviyo UI, or the raw \`api\` command with a
multipart-capable transport. \`upload-url\` (and base64 data-URIs in --url)
cover URL-based imports.

examples:
  klaviyo-axi images list --limit 20
  klaviyo-axi images get 7
  klaviyo-axi images upload-url --url https://www.example.com/banner.jpg --name "Banner" --confirm
  klaviyo-axi images update 7 --hidden true --confirm`;

const LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" } };

const UPLOAD_FLAGS: Record<string, FlagDefinition> = {
  url: { type: "string" },
  name: { type: "string" },
  hidden: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const UPDATE_FLAGS: Record<string, FlagDefinition> = {
  name: { type: "string" },
  hidden: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

/** Parse "true"/"false" flag text into a boolean (anything else fails loud). */
function flagBoolean(raw: string | undefined, flagName: string, commandPath: string): boolean | undefined {
  if (raw === undefined) return undefined;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new AxiError(`--${flagName} must be true or false, got: ${raw}`, "VALIDATION_ERROR", [
    `Run \`${commandPath} --help\` for usage`,
  ]);
}

export async function imagesCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return imagesList(rest, ctx);
    case "get":
      return imagesGet(rest, ctx);
    case "upload-url":
      return imagesUploadUrl(rest, ctx);
    case "update":
      return imagesUpdate(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: IMAGES_HELP };
    default:
      throw new AxiError(
        `unknown images subcommand: ${sub} (valid: list, get, upload-url, update)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi images --help` to see subcommands"],
      );
  }
}

function imageRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    name: snippet(asString(attrs["name"]), 40),
    hidden: asBoolean(attrs["hidden"]) === true ? "yes" : "no",
    updated: asString(attrs["updated_at"]),
  });
}

async function imagesList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi images list";
  const { values } = parseFlags(args, commandPath, LIST_FLAGS);
  const page = resolvePagination(values);
  const sort = requireString(values, "sort", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", "/api/images", {
    query: { ...paginationQuery(page), sort },
  });
  const rows = resourceRows(payload).map(imageRow);
  const out = listEnvelope("images", rows, payload, page, "0 images in the library", [
    "Run `klaviyo-axi images get <id>` for one image",
    "Run `klaviyo-axi images upload-url --url <u> --confirm` to import one",
  ]);
  return renderResult(out, json);
}

async function imagesGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi images get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/images/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no image found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi images list` to see image ids",
    ]);
  }
  const attrs = attributesOf(row);
  const out = compact({
    image: compact({
      id: asString(row["id"]),
      name: asString(attrs["name"]),
      url: asString(attrs["image_url"]),
      format: asString(attrs["format"]),
      size: asNumber(attrs["size"]),
      hidden: asBoolean(attrs["hidden"]),
      updated: asString(attrs["updated_at"]),
    }),
    help: [
      "Run `klaviyo-axi images update <id> --name <n> --confirm` to rename it",
      "Run `klaviyo-axi images list` to browse the library",
    ],
  });
  return renderResult(out, json);
}

async function imagesUploadUrl(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi images upload-url";
  const { values } = parseFlags(args, commandPath, UPLOAD_FLAGS);
  const url = requireString(values, "url", commandPath);
  if (url === undefined) {
    throw new AxiError("images upload-url requires --url <image-url>", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  const name = requireString(values, "name", commandPath);
  const hidden = flagBoolean(
    values["hidden"] as string | undefined,
    "hidden",
    commandPath,
  );
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `import an image from ${url} into the Klaviyo image library`);

  const payload = await ctx.client.request("POST", "/api/images", {
    body: {
      data: {
        type: "image",
        attributes: compact({ import_from_url: url, name, hidden }),
      },
    },
  });
  const row = asRecord(payload?.["data"]);
  const attrs = attributesOf(row);
  const out = compact({
    uploaded: asString(row?.["id"]) ?? "ok",
    name: asString(attrs["name"]) ?? name ?? url,
    url: asString(attrs["image_url"]),
    help: [
      "Run `klaviyo-axi images get <id>` to verify it",
      "Imports may take a moment to process",
    ],
  });
  return renderResult(out, json);
}

async function imagesUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi images update";
  const { values, positionals } = parseFlags(args, commandPath, UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const name = requireString(values, "name", commandPath);
  const hidden = flagBoolean(
    values["hidden"] as string | undefined,
    "hidden",
    commandPath,
  );
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (name === undefined && hidden === undefined) {
    throw new AxiError("images update requires --name and/or --hidden", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  requireConfirm(
    values,
    commandPath,
    `update image ${id}${name !== undefined ? ` (name -> "${name}")` : ""}${
      hidden !== undefined ? ` (hidden -> ${hidden})` : ""
    }`,
  );

  const payload = await ctx.client.request("PATCH", `/api/images/${encodeURIComponent(id)}`, {
    body: { data: { type: "image", id, attributes: compact({ name, hidden }) } },
  });
  const row = asRecord(payload?.["data"]);
  const attrs = attributesOf(row);
  const out = compact({
    updated: id,
    name: asString(attrs["name"]) ?? name,
    hidden: asBoolean(attrs["hidden"]) ?? hidden,
    help: ["Run `klaviyo-axi images get <id>` to verify"],
  });
  return renderResult(out, json);
}
