import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  oneOf,
  parseFlags,
  requireConfirm,
  requireString,
  splitCsv,
  type FlagDefinition,
} from "../lib/args.js";
import { asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import { attributesOf, resourceRow } from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

export const BACK_IN_STOCK_HELP = `klaviyo-axi back-in-stock - restock alert subscriptions

subcommands (write, require --confirm):
  back-in-stock subscribe --email <e> --variant-id <id> [--channels EMAIL,SMS]
    channels: EMAIL (default), PUSH, SMS, WHATSAPP

The subscription emails (or texts) the profile when the variant is back in
stock. The profile is identified by email; Klaviyo creates it if needed.

examples:
  klaviyo-axi back-in-stock subscribe --email customer@example.com --variant-id VAR1 --confirm
  klaviyo-axi back-in-stock subscribe --email customer@example.com --variant-id VAR1 --channels EMAIL,SMS --confirm`;

const CHANNELS = ["EMAIL", "PUSH", "SMS", "WHATSAPP"] as const;

const SUBSCRIBE_FLAGS: Record<string, FlagDefinition> = {
  email: { type: "string" },
  "variant-id": { type: "string" },
  channels: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

export async function backInStockCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "subscribe":
      return subscribe(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: BACK_IN_STOCK_HELP };
    default:
      throw new AxiError(`unknown back-in-stock subcommand: ${sub}`, "VALIDATION_ERROR", [
        "Valid: subscribe",
      ]);
  }
}

async function subscribe(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi back-in-stock subscribe";
  const { values, positionals } = parseFlags(args, commandPath, SUBSCRIBE_FLAGS);
  forbidExtraPositionals(positionals, 0, commandPath);
  const email = requireString(values, "email", commandPath);
  const variantId = requireString(values, "variant-id", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (email === undefined || variantId === undefined) {
    throw new AxiError("back-in-stock subscribe requires --email <e> and --variant-id <id>", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  const rawChannels = splitCsv(values["channels"] as string | undefined);
  const channels = rawChannels.length > 0 ? rawChannels : ["EMAIL"];
  for (const channel of channels) {
    oneOf({ channels: channel }, "channels", CHANNELS);
  }
  requireConfirm(
    values,
    commandPath,
    `subscribe ${email} to back-in-stock alerts for variant ${variantId} (${channels.join(",")}) — this messages a real person when it restocks`,
  );

  const payload = await ctx.client.request("POST", "/api/back-in-stock-subscriptions", {
    body: {
      data: {
        type: "back-in-stock-subscription",
        attributes: {
          channels,
          profile: { data: { type: "profile", attributes: { email } } },
        },
        relationships: { variant: { data: { type: "catalog-variant", id: variantId } } },
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    subscribed: asString(row?.["id"]) ?? email,
    email,
    variant: variantId,
    channels,
    status: asString(attributesOf(row)["status"]),
    help: [
      "Run `klaviyo-axi catalog variant get <variant-id>` to inspect the variant",
      "Run `klaviyo-axi profiles list --filter 'equals(email,\"...\")'` to find the profile",
    ],
  });
  return renderResult(out, json);
}
