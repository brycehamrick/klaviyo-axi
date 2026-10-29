import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import { forbidExtraPositionals, parseFlags, type FlagDefinition } from "../lib/args.js";
import { asRecord, asRecordArray, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import type { CommandContext } from "../context.js";

export const ACCOUNT_HELP = `klaviyo-axi account - the authenticated Klaviyo account

subcommands:
  account            organization contact info, industry, timezone, currency

The Klaviyo API serves exactly one account per API key.

examples:
  klaviyo-axi account`;

const GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" } };

export async function accountCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi account";
  const { positionals } = parseFlags(args, commandPath, GET_FLAGS);
  forbidExtraPositionals(positionals, 0, commandPath);
  const json = args.includes("--json");
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", "/api/accounts");
  const row = asRecordArray(payload?.["data"])[0];
  const attrs = asRecord(row?.["attributes"]);
  const contact = asRecord(attrs?.["contact_information"]);
  const street = asRecord(contact?.["street_address"]);
  const senderEmail = asString(contact?.["default_sender_email"]);
  const senderName = asString(contact?.["default_sender_name"]);
  const out = compact({
    account: asString(row?.["id"]),
    organization: asString(contact?.["organization_name"]),
    sender: senderEmail === undefined ? senderName : senderName === undefined ? senderEmail : `${senderName} <${senderEmail}>`,
    website: asString(contact?.["website_url"]),
    industry: asString(attrs?.["industry"]),
    timezone: asString(attrs?.["timezone"]),
    currency: asString(attrs?.["preferred_currency"]),
    address:
      street === undefined
        ? undefined
        : [
            asString(street["address1"]),
            asString(street["address2"]),
            asString(street["city"]),
            asString(street["region"]),
            asString(street["zip"]),
            asString(street["country"]),
          ]
            .filter((part): part is string => part !== undefined)
            .join(", "),
    help: ["Run `klaviyo-axi profiles list` to browse the audience"],
  });
  return renderResult(out, json);
}
