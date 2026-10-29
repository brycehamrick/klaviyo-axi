import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  parseFlags,
  requirePositional,
  requireString,
  splitCsv,
  type FlagDefinition,
} from "../lib/args.js";
import { asNumber, asRecord, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import {
  attributesOf,
  listEnvelope,
  resourceRow,
  resourceRows,
  type ResolvedPagination,
} from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

export const BILLING_HELP = `klaviyo-axi billing - plan usage for the current billing period

subcommands (read):
  billing usage [--types a,b] [--filter <expr>]     usage rows per usage type
  billing usage get <type>                          one usage type, e.g. email_sends

Each row reports the CURRENT billing period only (period_start..period_end);
Klaviyo's API does not expose historical timeframes. Rows carry usage_used /
usage_max plus the unit (messages, profiles, credits, USD, ...). Use --filter
for raw expressions like any(id,['email_sends','customer_hub_active_profiles']).

examples:
  klaviyo-axi billing usage
  klaviyo-axi billing usage --types email_sends,customer_hub_active_profiles
  klaviyo-axi billing usage get email_sends`;

const USAGE_FLAGS: Record<string, FlagDefinition> = {
  types: { type: "string" },
  filter: { type: "string" },
  fields: { type: "string" },
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" } };

export async function billingCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "usage":
      return billingUsage(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: BILLING_HELP };
    default:
      throw new AxiError(
        `unknown billing subcommand: ${sub} (valid: usage)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi billing --help` to see subcommands"],
      );
  }
}

function usageRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    usage_used: asNumber(attrs["usage_used"]),
    usage_max: asNumber(attrs["usage_max"]),
    unit: asString(attrs["unit"]),
    period_end: asString(attrs["period_end"]),
  });
}

async function billingUsage(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const action = args[0];
  if (action === "get") {
    return billingUsageGet(args.slice(1), ctx);
  }
  const commandPath = "klaviyo-axi billing usage";
  const { values, positionals } = parseFlags(args, commandPath, USAGE_FLAGS);
  forbidExtraPositionals(positionals, 0, commandPath);
  const types = splitCsv(values["types"] as string | undefined);
  const rawFilter = requireString(values, "filter", commandPath);
  const fields = requireString(values, "fields", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const built = types.length > 0 ? `any(id,[${types.map((t) => `"${t}"`).join(",")}])` : undefined;
  const filter = [rawFilter, built].filter((part): part is string => part !== undefined).join(",") || undefined;

  const payload = await ctx.client.request("GET", "/api/billing-usage", {
    query: { filter, "fields[billing-usage]": fields },
  });
  const rows = resourceRows(payload).map(usageRow);
  const page: ResolvedPagination = { pageSize: 100 };
  const out = listEnvelope("usage", rows, payload, page, "0 usage rows (no billing usage visible to this key)", [
    "Run `klaviyo-axi billing usage get <type>` for one usage type",
    "This endpoint reports the current billing period only",
  ]);
  return renderResult(out, json);
}

async function billingUsageGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi billing usage get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "type", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/billing-usage/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no billing usage found for type ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi billing usage` to see available usage types",
    ]);
  }
  const attrs = attributesOf(row);
  const used = asNumber(attrs["usage_used"]);
  const max = asNumber(attrs["usage_max"]);
  const out = compact({
    usage: compact({
      id: asString(row["id"]),
      usage_used: used,
      usage_max: max,
      unit: asString(attrs["unit"]),
      period_start: asString(attrs["period_start"]),
      period_end: asString(attrs["period_end"]),
      as_of: asString(attrs["as_of"]),
      pct_used:
        used !== undefined && max !== undefined && max > 0
          ? Math.round((used / max) * 1000) / 10
          : undefined,
    }),
    help: [
      "Run `klaviyo-axi billing usage` for all usage types",
      "Usage resets at period_end (current billing period only)",
    ],
  });
  return renderResult(out, json);
}
