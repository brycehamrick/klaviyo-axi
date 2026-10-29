import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  oneOf,
  parseFlags,
  requireConfirm,
  requirePositional,
  requireString,
  type FlagDefinition,
} from "../lib/args.js";
import { asRecord, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import {
  attributesOf,
  CURSOR_PAGINATION_HELP,
  listEnvelope,
  paginationQuery,
  PAGINATION_FLAGS,
  QUERY_FLAGS,
  QUERY_FLAGS_HELP,
  relationshipId,
  resolvePagination,
  resourceRow,
  resourceRows,
} from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

export const PUSH_TOKENS_HELP = `klaviyo-axi push-tokens - device push tokens (APNs / FCM)

subcommands (read):
  push-tokens list [--profile-id <id>]   tokens (masked); scoped to one profile
                                        via the profile relationship endpoint
  push-tokens get <token>                one token; <token> is the raw token value

subcommands (write, require --confirm):
  push-tokens create --token <t> --platform ios|android --profile-id <id>
      [--enablement-status AUTHORIZED|DENIED|NOT_DETERMINED|PROVISIONAL|UNAUTHORIZED]
      [--background AVAILABLE|DENIED|RESTRICTED] [--metadata <json>]
                                        register a device token (vendor inferred
                                        from platform: ios->apns, android->fcm)
  push-tokens delete <token>            unregister the token (device stops
                                        receiving pushes)

notes:
  - tokens are secrets; list/get mask them to the last 4 chars (--full shows all)
  - the API addresses tokens BY VALUE, so <token> in get/delete is the raw token

common list flags:
${CURSOR_PAGINATION_HELP}
${QUERY_FLAGS_HELP}

examples:
  klaviyo-axi push-tokens list --limit 50
  klaviyo-axi push-tokens list --profile-id <profile-id>
  klaviyo-axi push-tokens create --token <t> --platform ios --profile-id <id> --confirm`;

const LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  "profile-id": { type: "string" },
  full: { type: "boolean" },
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = { full: { type: "boolean" }, json: { type: "boolean" } };

const CREATE_FLAGS: Record<string, FlagDefinition> = {
  token: { type: "string" },
  platform: { type: "string" },
  "profile-id": { type: "string" },
  "enablement-status": { type: "string" },
  background: { type: "string" },
  metadata: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

/** Mask a push token to its last 4 characters: "abcd1234" -> "...1234". */
export function maskToken(token: string | undefined, full: boolean): string | undefined {
  if (token === undefined) return undefined;
  if (full) return token;
  return `\u2026${token.slice(-4)}`;
}

export async function pushTokensCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return tokensList(rest, ctx);
    case "get":
      return tokensGet(rest, ctx);
    case "create":
      return tokensCreate(rest, ctx);
    case "delete":
      return tokensDelete(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: PUSH_TOKENS_HELP };
    default:
      throw new AxiError(
        `unknown push-tokens subcommand: ${sub} (valid: list, get, create, delete)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi push-tokens --help` to see subcommands"],
      );
  }
}

function tokenRow(row: Record<string, unknown>, full: boolean): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: maskToken(asString(row["id"]), full),
    platform: asString(attrs["platform"]),
    enabled: asString(attrs["enablement_status"]),
    profile_id: relationshipId(row, "profile"),
  });
}

async function tokensList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi push-tokens list";
  const { values } = parseFlags(args, commandPath, LIST_FLAGS);
  const page = resolvePagination(values);
  const profileId = requireString(values, "profile-id", commandPath);
  const filter = requireString(values, "filter", commandPath);
  const full = values["full"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const path = profileId !== undefined
    ? `/api/profiles/${encodeURIComponent(profileId)}/push-tokens`
    : "/api/push-tokens";
  const payload = await ctx.client.request("GET", path, {
    query: { ...paginationQuery(page), filter },
  });
  const rows = resourceRows(payload).map((row) => tokenRow(row, full));
  const out = listEnvelope("push_tokens", rows, payload, page, "0 push tokens", [
    "Run `klaviyo-axi push-tokens get <token>` for one (token value is the id)",
    "Run `klaviyo-axi push-tokens list --full` to see complete token values",
    "Run `klaviyo-axi push-tokens delete <token> --confirm` to unregister one",
  ]);
  return renderResult(out, json);
}

async function tokensGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi push-tokens get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const token = requirePositional(positionals, 0, "token", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const full = values["full"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/push-tokens/${encodeURIComponent(token)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no push token found for ${maskToken(token, full)}`, "NOT_FOUND", [
      "Run `klaviyo-axi push-tokens list` to see tokens (masked)",
    ]);
  }
  const attrs = attributesOf(row);
  const out = compact({
    push_token: compact({
      token: maskToken(asString(row["id"]), full),
      platform: asString(attrs["platform"]),
      vendor: asString(attrs["vendor"]),
      enablement_status: asString(attrs["enablement_status"]),
      background: asString(attrs["background"]),
      recorded: asString(attrs["recorded_date"]),
      metadata: asRecord(attrs["metadata"]),
      profile_id: relationshipId(row, "profile"),
    }),
    help: [
      "Run `klaviyo-axi push-tokens get <token> --full` for the full token value",
      "Run `klaviyo-axi push-tokens delete <token> --confirm` to unregister it",
    ],
  });
  return renderResult(out, json);
}

async function tokensCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi push-tokens create";
  const { values, positionals } = parseFlags(args, commandPath, CREATE_FLAGS);
  forbidExtraPositionals(positionals, 0, commandPath);
  const token = requireString(values, "token", commandPath);
  const platform = oneOf(values, "platform", ["ios", "android"] as const);
  const profileId = requireString(values, "profile-id", commandPath);
  const enablementStatus = oneOf(values, "enablement-status", [
    "AUTHORIZED",
    "DENIED",
    "NOT_DETERMINED",
    "PROVISIONAL",
    "UNAUTHORIZED",
  ] as const);
  const background = oneOf(values, "background", ["AVAILABLE", "DENIED", "RESTRICTED"] as const);
  const json = values["json"] === true;
  if (token === undefined || platform === undefined || profileId === undefined) {
    throw new AxiError("push-tokens create requires --token, --platform <ios|android>, and --profile-id", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  requireApiKey(ctx, commandPath);
  requireConfirm(
    values,
    commandPath,
    `register push token ${maskToken(token, false)} (${platform}) for profile ${profileId}`,
  );

  await ctx.client.request("POST", "/api/push-tokens", {
    body: {
      data: {
        type: "push-token",
        attributes: compact({
          token,
          platform,
          vendor: platform === "ios" ? "apns" : "fcm",
          enablement_status: enablementStatus,
          background,
          profile: { data: { type: "profile", id: profileId } },
        }),
      },
    },
  });
  const out = compact({
    registered: maskToken(token, false),
    platform,
    profile_id: profileId,
    help: [
      "Run `klaviyo-axi push-tokens list --profile-id <id>` to verify",
      "Registration is accepted asynchronously (HTTP 202)",
    ],
  });
  return renderResult(out, json);
}

async function tokensDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi push-tokens delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const token = requirePositional(positionals, 0, "token", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `unregister push token ${maskToken(token, false)} (the device stops receiving pushes)`);

  await ctx.client.request("DELETE", `/api/push-tokens/${encodeURIComponent(token)}`);
  const out = compact({
    deleted: maskToken(token, false),
    help: ["Run `klaviyo-axi push-tokens list` to verify"],
  });
  return renderResult(out, json);
}
