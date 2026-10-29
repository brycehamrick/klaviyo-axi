import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  parseFlags,
  requirePositional,
  type FlagDefinition,
} from "../lib/args.js";
import { asRecord, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import { attributesOf } from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

export const PRIVACY_HELP = `klaviyo-axi privacy - GDPR-style profile deletion

subcommands (write, require --confirm):
  privacy delete <email>        request erasure of the profile identified by email

THIS IS THE MOST DESTRUCTIVE OPERATION IN THE CLI. \`privacy delete\` files a
Klaviyo data-privacy deletion job (GDPR-style erasure):

  - PERMANENT and IRREVERSIBLE: the profile and associated personal data are
    erased; there is no undo and no cancel.
  - Analytics/history tied to the profile are affected (the profile is removed
    from Klaviyo analytics).
  - Klaviyo processes the job within 7 days; the profile may remain visible
    until it completes.
  - Unlike \`lists remove\`, this deletes the person, not a membership.

Verify the email before running. If you only want to stop messaging, prefer
suppression or unsubscribes instead.

examples:
  klaviyo-axi privacy delete someone@example.com --confirm`;

const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

export async function privacyCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "delete":
      return privacyDelete(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: PRIVACY_HELP };
    default:
      throw new AxiError(
        `unknown privacy subcommand: ${sub} (valid: delete)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi privacy --help` to see subcommands"],
      );
  }
}

async function privacyDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi privacy delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const email = requirePositional(positionals, 0, "email", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  // LOUDEST gate in the CLI: fail with the full consequences BEFORE any call.
  if (values["confirm"] !== true) {
    throw new AxiError(
      `privacy delete requires --confirm: this PERMANENTLY and IRREVERSIBLY erases the profile for ${email} ` +
        `and associated personal data (GDPR-style deletion job). Analytics history tied to the profile is ` +
        `affected, Klaviyo processes the job within 7 days, and it cannot be undone or canceled`,
      "VALIDATION_ERROR",
      [
        `Would request permanent, irreversible deletion of profile ${email}`,
        "If you only want to stop messaging, use suppression/unsubscribe instead",
        "Rerun with --confirm to apply",
      ],
    );
  }

  const payload = await ctx.client.request("POST", "/api/data-privacy-deletion-jobs", {
    body: {
      data: {
        type: "data-privacy-deletion-job",
        attributes: {
          profile: {
            data: {
              type: "profile",
              attributes: { email },
            },
          },
        },
      },
    },
  });
  const row = asRecord(payload?.["data"]);
  const out = compact({
    deletion_job: compact({
      id: asString(row?.["id"]) ?? "submitted",
      email,
      status: asString(attributesOf(row)["status"]) ?? "requested",
    }),
    result: `deletion requested for ${email} (Klaviyo processes it within 7 days)`,
    help: [
      "The job is permanent and irreversible; the profile may show until processing completes",
      "Run `klaviyo-axi profiles list --filter 'equals(email,\"...\")'` later to confirm removal",
    ],
  });
  return renderResult(out, json);
}
