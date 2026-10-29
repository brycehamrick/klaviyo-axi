import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  oneOf,
  parseFlags,
  parseJsonObjectFlag,
  requireConfirm,
  requirePositional,
  requireString,
  type FlagDefinition,
} from "../lib/args.js";
import { asRecord, asRecordArray, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import {
  attributesOf,
  CURSOR_PAGINATION_HELP,
  listEnvelope,
  paginationQuery,
  PAGINATION_FLAGS,
  relationshipId,
  resolvePagination,
  resourceRow,
  resourceRows,
  type ResolvedPagination,
} from "../lib/jsonapi.js";
import type { CommandContext } from "../context.js";

export const SMS_HELP = `klaviyo-axi sms - SMS senders, toll-free registrations, account configuration

subcommands (read):
  sms senders list               senders: number, type, status (page size max 20)
  sms senders get <id>           one sender + its registration status
  sms registrations get <id>     one toll-free registration (failures, decision)
  sms configurations get <id>    account SMS config; id = company id

subcommands (write, require --confirm):
  sms senders create --country US|CA --registration <json> [--forwarding-number <e164>]
                                 request a toll-free sender; --registration is the
                                 verification attributes JSON (see below)
  sms registrations create --sender-id <id> --first-name <n> --last-name <n>
      --phone-number <e164> --email <e> --address <json> --business-name <n>
      --business-website <url> --business-type <type> [optional business flags]
                                 submit/refresh toll-free verification for a sender
  sms configurations create --org-prefix <p>
                                 set the branding prefix on outbound SMS (<= 50 chars)

sender create --registration JSON (required keys):
  {"first_name":"...","last_name":"...","phone_number":"+15551234567",
   "email":"you@example.com","address":{"street_address_1":"...","city":"...",
   "region":"...","postal_code":"...","country":"US"},
   "business_name":"...","business_website":"https://...","business_type":"PRIVATE_PROFIT"}

common list flags (senders list only):
${CURSOR_PAGINATION_HELP}

examples:
  klaviyo-axi sms senders list
  klaviyo-axi sms senders get <id>
  klaviyo-axi sms configurations create --org-prefix "Acme" --confirm`;

const SENDERS_LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  sort: { type: "string" },
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" } };

const SENDERS_CREATE_FLAGS: Record<string, FlagDefinition> = {
  country: { type: "string" },
  registration: { type: "string" },
  "forwarding-number": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const REGISTRATION_CREATE_FLAGS: Record<string, FlagDefinition> = {
  "sender-id": { type: "string" },
  "first-name": { type: "string" },
  "last-name": { type: "string" },
  "phone-number": { type: "string" },
  email: { type: "string" },
  address: { type: "string" },
  "business-name": { type: "string" },
  "business-website": { type: "string" },
  "business-type": { type: "string" },
  "doing-business-as": { type: "string" },
  "business-registration-country": { type: "string" },
  "business-registration-authority": { type: "string" },
  "business-registration-number": { type: "string" },
  "privacy-policy-url": { type: "string" },
  "terms-of-service-url": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const CONFIGURATIONS_CREATE_FLAGS: Record<string, FlagDefinition> = {
  "org-prefix": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

export async function smsCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "senders":
      return smsSenders(rest, ctx);
    case "registrations":
      return smsRegistrations(rest, ctx);
    case "configurations":
      return smsConfigurations(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: SMS_HELP };
    default:
      throw new AxiError(
        `unknown sms subcommand: ${sub} (valid: senders, registrations, configurations)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi sms --help` to see subcommands"],
      );
  }
}

function senderRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  const details = asRecord(attrs["sender_details"]);
  return compact({
    id: asString(row["id"]),
    number: asString(attrs["sender_identifier"]),
    type: asString(attrs["sender_type"]),
    status: asString(attrs["status"]),
    country: asString(details?.["country"]),
  });
}

async function smsSenders(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const action = args[0];
  const rest = args.slice(1);
  switch (action) {
    case "list":
      return sendersList(rest, ctx);
    case "get":
      return sendersGet(rest, ctx);
    case "create":
      return sendersCreate(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: SMS_HELP };
    default:
      throw new AxiError(
        `unknown sms senders subcommand: ${action} (valid: list, get, create)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi sms --help` to see subcommands"],
      );
  }
}

async function sendersList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi sms senders list";
  const { values } = parseFlags(args, commandPath, SENDERS_LIST_FLAGS);
  // Klaviyo caps this endpoint at 20 per page (default 10).
  const page = resolvePagination(values, { pageSize: 10 });
  page.pageSize = Math.min(page.pageSize, 20);
  const sort = requireString(values, "sort", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", "/api/text-messaging-senders", {
    query: { ...paginationQuery(page), sort },
  });
  const rows = resourceRows(payload).map(senderRow);
  const out = listEnvelope("senders", rows, payload, page, "0 SMS senders", [
    "Run `klaviyo-axi sms senders get <id>` for one sender",
    "Run `klaviyo-axi sms senders create --country US --registration <json> --confirm` to request one",
  ]);
  return renderResult(out, json);
}

async function sendersGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi sms senders get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/text-messaging-senders/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no SMS sender found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi sms senders list` to see senders",
    ]);
  }
  const out = compact({
    sender: senderRow(row),
    registration_id: relationshipId(row, "text-messaging-sender-registration"),
    help: [
      "Run `klaviyo-axi sms registrations get <registration-id>` for verification status",
    ],
  });
  return renderResult(out, json);
}

async function sendersCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi sms senders create";
  const { values, positionals } = parseFlags(args, commandPath, SENDERS_CREATE_FLAGS);
  forbidExtraPositionals(positionals, 0, commandPath);
  const country = oneOf(values, "country", ["US", "CA"] as const);
  const registration = parseJsonObjectFlag(values, "registration");
  const forwardingNumber = requireString(values, "forwarding-number", commandPath);
  const json = values["json"] === true;
  if (country === undefined) {
    throw new AxiError("sms senders create requires --country US|CA (toll-free senders only in this API revision)", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  if (registration === undefined) {
    throw new AxiError("sms senders create requires --registration <json> (verification attributes)", "VALIDATION_ERROR", [
      "See `klaviyo-axi sms --help` for the required JSON shape",
    ]);
  }
  requireApiKey(ctx, commandPath);
  requireConfirm(
    values,
    commandPath,
    `request a new toll-free SMS sender (country ${country}) with carrier verification - starts a registration`,
  );

  const payload = await ctx.client.request("POST", "/api/text-messaging-senders", {
    body: {
      data: {
        type: "text-messaging-sender",
        attributes: compact({
          sender_type: "toll_free",
          sender_details: { country },
          "text-messaging-sender-registration": {
            data: { type: "text-messaging-sender-registration", attributes: registration },
          },
          forwarding_number: forwardingNumber,
        }),
      },
    },
  });
  const row = asRecord(payload?.["data"]);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    status: asString(attributesOf(row)["status"]),
    registration_id: relationshipId(row ?? {}, "text-messaging-sender-registration"),
    help: [
      "Run `klaviyo-axi sms registrations get <registration-id>` to track verification",
      "Toll-free verification can take days; watch the registration status",
    ],
  });
  return renderResult(out, json);
}

async function smsRegistrations(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const action = args[0];
  const rest = args.slice(1);
  switch (action) {
    case "get":
      return registrationsGet(rest, ctx);
    case "create":
      return registrationsCreate(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: SMS_HELP };
    default:
      throw new AxiError(
        `unknown sms registrations subcommand: ${action} (valid: get, create)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi sms --help` to see subcommands"],
      );
  }
}

function registrationRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    status: asString(attrs["status"]),
    failures: asRecordArray(attrs["failures"]).map((failure) => asString(failure["detail"])),
    submitted: asString(attrs["submitted_at"]),
    decided: asString(attrs["decided_at"]),
    updated: asString(attrs["updated_at"]),
  });
}

async function registrationsGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi sms registrations get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request(
    "GET",
    `/api/text-messaging-sender-registrations/${encodeURIComponent(id)}`,
  );
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no SMS registration found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi sms senders get <id>` to find the registration id",
    ]);
  }
  const out = compact({
    registration: registrationRow(row),
    sender_id: relationshipId(row, "text-messaging-sender"),
    help: [
      "Run `klaviyo-axi sms registrations create ... --confirm` to resubmit after fixing failures",
    ],
  });
  return renderResult(out, json);
}

async function registrationsCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi sms registrations create";
  const { values, positionals } = parseFlags(args, commandPath, REGISTRATION_CREATE_FLAGS);
  forbidExtraPositionals(positionals, 0, commandPath);
  const senderId = requireString(values, "sender-id", commandPath);
  const firstName = requireString(values, "first-name", commandPath);
  const lastName = requireString(values, "last-name", commandPath);
  const phoneNumber = requireString(values, "phone-number", commandPath);
  const email = requireString(values, "email", commandPath);
  const address = parseJsonObjectFlag(values, "address");
  const businessName = requireString(values, "business-name", commandPath);
  const businessWebsite = requireString(values, "business-website", commandPath);
  const businessType = requireString(values, "business-type", commandPath);
  const doingBusinessAs = requireString(values, "doing-business-as", commandPath);
  const businessCountry = requireString(values, "business-registration-country", commandPath);
  const businessAuthority = requireString(values, "business-registration-authority", commandPath);
  const businessNumber = requireString(values, "business-registration-number", commandPath);
  const privacyUrl = requireString(values, "privacy-policy-url", commandPath);
  const termsUrl = requireString(values, "terms-of-service-url", commandPath);
  const json = values["json"] === true;

  const missing: string[] = [];
  for (const [flag, value] of [
    ["--sender-id", senderId],
    ["--first-name", firstName],
    ["--last-name", lastName],
    ["--phone-number", phoneNumber],
    ["--email", email],
    ["--address", address],
    ["--business-name", businessName],
    ["--business-website", businessWebsite],
    ["--business-type", businessType],
  ] as Array<[string, unknown]>) {
    if (value === undefined) missing.push(flag);
  }
  if (missing.length > 0) {
    throw new AxiError(
      `sms registrations create requires: ${missing.join(", ")}`,
      "VALIDATION_ERROR",
      [`Run \`${commandPath} --help\` for usage`],
    );
  }
  requireApiKey(ctx, commandPath);
  requireConfirm(
    values,
    commandPath,
    `submit toll-free verification for SMS sender ${senderId} (carrier review; business contact data is shared)`,
  );

  const payload = await ctx.client.request("POST", "/api/text-messaging-sender-registrations", {
    body: {
      data: {
        type: "text-messaging-sender-registration",
        attributes: compact({
          first_name: firstName,
          last_name: lastName,
          phone_number: phoneNumber,
          email,
          address,
          business_name: businessName,
          business_website: businessWebsite,
          business_type: businessType,
          doing_business_as: doingBusinessAs,
          business_registration_country: businessCountry,
          business_registration_authority: businessAuthority,
          business_registration_number: businessNumber,
          privacy_policy_url: privacyUrl,
          terms_of_service_url: termsUrl,
        }),
        relationships: {
          "text-messaging-sender": { data: { type: "text-messaging-sender", id: senderId } },
        },
      },
    },
  });
  const row = asRecord(payload?.["data"]);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    status: asString(attributesOf(row)["status"]),
    help: [
      "Run `klaviyo-axi sms registrations get <id>` to track the decision",
      "Carriers typically decide within days; failures list what to fix",
    ],
  });
  return renderResult(out, json);
}

async function smsConfigurations(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const action = args[0];
  const rest = args.slice(1);
  switch (action) {
    case "get":
      return configurationsGet(rest, ctx);
    case "create":
      return configurationsCreate(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: SMS_HELP };
    default:
      throw new AxiError(
        `unknown sms configurations subcommand: ${action} (valid: get, create)`,
        "VALIDATION_ERROR",
        ["Run `klaviyo-axi sms --help` to see subcommands"],
      );
  }
}

async function configurationsGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi sms configurations get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request(
    "GET",
    `/api/text-messaging-configurations/${encodeURIComponent(id)}`,
  );
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no SMS configuration found with id ${id} (id must equal the company id)`, "NOT_FOUND", [
      "Run `klaviyo-axi account` for the company id",
    ]);
  }
  const attrs = attributesOf(row);
  const out = compact({
    configuration: compact({
      id: asString(row["id"]),
      org_prefix: asString(attrs["org_prefix"]),
      opt_out_language: asString(attrs["opt_out_language"]),
      status: asString(attrs["status"]),
      updated: asString(attrs["updated_at"]),
    }),
    help: [
      "Run `klaviyo-axi sms configurations create --org-prefix <p> --confirm` to change the prefix",
    ],
  });
  return renderResult(out, json);
}

async function configurationsCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi sms configurations create";
  const { values, positionals } = parseFlags(args, commandPath, CONFIGURATIONS_CREATE_FLAGS);
  forbidExtraPositionals(positionals, 0, commandPath);
  const orgPrefix = requireString(values, "org-prefix", commandPath);
  const json = values["json"] === true;
  if (orgPrefix === undefined) {
    throw new AxiError("sms configurations create requires --org-prefix <p> (max 50 chars)", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  requireApiKey(ctx, commandPath);
  requireConfirm(
    values,
    commandPath,
    `set the account SMS branding prefix to "${orgPrefix}" (it is prepended to outbound SMS)`,
  );

  const payload = await ctx.client.request("POST", "/api/text-messaging-configurations", {
    body: {
      data: {
        type: "text-messaging-configuration",
        attributes: { org_prefix: orgPrefix },
      },
    },
  });
  const row = asRecord(payload?.["data"]);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    org_prefix: asString(attributesOf(row)["org_prefix"]) ?? orgPrefix,
    help: ["Run `klaviyo-axi sms configurations get <company-id>` to verify"],
  });
  return renderResult(out, json);
}
