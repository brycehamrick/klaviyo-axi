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
  type FlagDefinition,
} from "../lib/args.js";
import { asBoolean, asRecord, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import {
  attributesOf,
  listEnvelope,
  resourceRow,
  resourceRows,
  type ResolvedPagination,
} from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

export const TRACKING_HELP = `klaviyo-axi tracking - UTM + custom link-tracking settings

subcommands (read):
  tracking list            the account's tracking settings (one row per account)
  tracking get <id>        full settings; id is the account id (see \`account\`)

subcommands (write, require --confirm):
  tracking update <id> [--auto-add-parameters <true|false>] [--utm-source <json>]
      [--utm-medium <json>] [--utm-campaign <json>] [--utm-id <json>]
      [--utm-term <json>] [--custom-parameters <json-array>]
                           patch tracking settings; omitted fields stay unchanged

UTM value JSON blocks (per channel; type static or dynamic):
  {"flow":{"type":"static","value":"welcome"},"campaign":{"type":"dynamic","value":"campaign_name"}}
Custom parameters: [{"name":"src","campaign":{"type":"static","value":"spring"}}]

examples:
  klaviyo-axi tracking list
  klaviyo-axi tracking get <account-id>
  klaviyo-axi tracking update <account-id> --utm-medium '{"flow":{"type":"static","value":"email"}}' --confirm`;

const LIST_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" } };

const GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" } };

const UPDATE_FLAGS: Record<string, FlagDefinition> = {
  "auto-add-parameters": { type: "string" },
  "utm-source": { type: "string" },
  "utm-medium": { type: "string" },
  "utm-campaign": { type: "string" },
  "utm-id": { type: "string" },
  "utm-term": { type: "string" },
  "custom-parameters": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

function flagBoolean(raw: string | undefined, flagName: string, commandPath: string): boolean | undefined {
  if (raw === undefined) return undefined;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new AxiError(`--${flagName} must be true or false, got: ${raw}`, "VALIDATION_ERROR", [
    `Run \`${commandPath} --help\` for usage`,
  ]);
}

export async function trackingCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return trackingList(rest, ctx);
    case "get":
      return trackingGet(rest, ctx);
    case "update":
      return trackingUpdate(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: TRACKING_HELP };
    default:
      throw new AxiError(
        `unknown tracking subcommand: ${sub} (valid: list, get, update)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi tracking --help` to see subcommands"],
      );
  }
}

/** Flatten a TrackingParamDTO block for rows: "static:welcome" / "dynamic:campaign_name". */
function paramSummary(value: unknown): string | undefined {
  const block = asRecord(value);
  if (block === undefined) return undefined;
  const parts: string[] = [];
  for (const channel of ["flow", "campaign"]) {
    const param = asRecord(block[channel]);
    if (param === undefined) continue;
    parts.push(`${channel}=${asString(param["type"]) ?? "?"}:${asString(param["value"]) ?? "?"}`);
  }
  return parts.length > 0 ? parts.join(" ") : undefined;
}

function trackingRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    auto_add: asBoolean(attrs["auto_add_parameters"]) === true ? "yes" : "no",
    utm_source: paramSummary(attrs["utm_source"]),
    utm_medium: paramSummary(attrs["utm_medium"]),
    utm_campaign: paramSummary(attrs["utm_campaign"]),
  });
}

function trackingFull(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    auto_add_parameters: asBoolean(attrs["auto_add_parameters"]),
    utm_source: asRecord(attrs["utm_source"]),
    utm_medium: asRecord(attrs["utm_medium"]),
    utm_campaign: asRecord(attrs["utm_campaign"]),
    utm_id: asRecord(attrs["utm_id"]),
    utm_term: asRecord(attrs["utm_term"]),
    custom_parameters: attrs["custom_parameters"],
  });
}

async function trackingList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi tracking list";
  const { values, positionals } = parseFlags(args, commandPath, LIST_FLAGS);
  forbidExtraPositionals(positionals, 0, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  // The endpoint serves exactly one row per account (page[size] max 1).
  const payload = await ctx.client.request("GET", "/api/tracking-settings");
  const rows = resourceRows(payload).map(trackingRow);
  const page: ResolvedPagination = { pageSize: 1 };
  const out = listEnvelope("tracking", rows, payload, page, "0 tracking settings (account has none configured)", [
    "Run `klaviyo-axi tracking get <account-id>` for full settings",
    "Run `klaviyo-axi account` to find the account id",
  ]);
  return renderResult(out, json);
}

async function trackingGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi tracking get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/tracking-settings/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no tracking settings found with id ${id} (id is the account id)`, "NOT_FOUND", [
      "Run `klaviyo-axi account` for the account id",
    ]);
  }
  const out = compact({
    tracking: trackingFull(row),
    help: [
      "Run `klaviyo-axi tracking update <id> --utm-source <json> --confirm` to change parameters",
    ],
  });
  return renderResult(out, json);
}

async function trackingUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi tracking update";
  const { values, positionals } = parseFlags(args, commandPath, UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const autoAdd = flagBoolean(
    values["auto-add-parameters"] as string | undefined,
    "auto-add-parameters",
    commandPath,
  );
  const utmSource = parseJsonObjectFlag(values, "utm-source");
  const utmMedium = parseJsonObjectFlag(values, "utm-medium");
  const utmCampaign = parseJsonObjectFlag(values, "utm-campaign");
  const utmId = parseJsonObjectFlag(values, "utm-id");
  const utmTerm = parseJsonObjectFlag(values, "utm-term");
  const customParameters = parseJsonArrayFlag(values, "custom-parameters");
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const attributes = compact({
    auto_add_parameters: autoAdd,
    utm_source: utmSource,
    utm_medium: utmMedium,
    utm_campaign: utmCampaign,
    utm_id: utmId,
    utm_term: utmTerm,
    custom_parameters: customParameters,
  });
  if (Object.keys(attributes).length === 0) {
    throw new AxiError(
      "tracking update requires at least one of --auto-add-parameters, --utm-*, --custom-parameters",
      "VALIDATION_ERROR",
      [`Run \`${commandPath} --help\` for usage`],
    );
  }
  requireConfirm(values, commandPath, `update tracking settings for account ${id} (${Object.keys(attributes).join(", ")})`);

  const payload = await ctx.client.request("PATCH", `/api/tracking-settings/${encodeURIComponent(id)}`, {
    body: { data: { type: "tracking-setting", id, attributes } },
  });
  const row = asRecord(payload?.["data"]);
  const out = compact({
    updated: asString(row?.["id"]) ?? id,
    help: ["Run `klaviyo-axi tracking get <id>` to verify"],
  });
  return renderResult(out, json);
}
