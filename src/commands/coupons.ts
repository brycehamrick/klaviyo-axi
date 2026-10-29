import { AxiError } from "axi-sdk-js";
import type { AxiRenderable } from "../lib/output.js";
import { renderResult } from "../lib/output.js";
import {
  forbidExtraPositionals,
  oneOf,
  parseFlags,
  parseJsonArrayFlag,
  requireConfirm,
  requirePositional,
  requireString,
  type FlagDefinition,
  type FlagValues,
} from "../lib/args.js";
import { asRecord, asString, compact, isRecord } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import {
  attributesOf,
  CURSOR_PAGINATION_HELP,
  filterEquals,
  filterCompare,
  listEnvelope,
  mergeFilters,
  andFilters,
  paginationQuery,
  PAGINATION_FLAGS,
  relationshipId,
  relationshipIds,
  resolvePagination,
  resourceRow,
  resourceRows,
  toDateTime,
} from "../lib/jsonapi.js";
import { snippet, truncateText, truncationHint } from "../lib/truncate.js";
import type { CommandContext } from "../context.js";

export const COUPONS_HELP = `klaviyo-axi coupons - coupon definitions and individual coupon codes

subcommands (read):
  coupons list                       browse coupons
  coupons get <id>                   one coupon: description, assigner rules
  coupons codes [id]                 coupon codes (all, or for one coupon)
  coupons code get <id>              one code: unique_code, status, expiry

subcommands (write, require --confirm):
  coupons create --external-id <x> [--description <d>]
                  [--assigner-used <m>] [--assigner-unused-expired <m>]
  coupons update <id> [--description] [--assigner-used] [--assigner-unused-expired]
  coupons delete <id>
  coupons code create --coupon-id <id> --code <c> [--expires-at <dt>]
  coupons code update <id> [--status <s>] [--expires-at <dt>]
  coupons code delete <id>
  coupons codes bulk-create --payload <json array of coupon-code resources>

notes:
  coupons have no name attribute; external_id (e.g. "10OFF") is the identifier
  code status values: UNASSIGNED, PROCESSING, ASSIGNED_TO_PROFILE,
    VERSION_NOT_ACTIVE, DELETING, USED
  assigner-used: ALWAYS_ASSIGN, ASSIGN_IF_EXPIRED, NEVER_ASSIGN
  assigner-unused-expired: ALWAYS_ASSIGN, NEVER_ASSIGN

common list flags:
${CURSOR_PAGINATION_HELP}
  --filter <expr>      raw Klaviyo filter (codes list only), e.g.
                       'equals(coupon.id,"10OFF")'

examples:
  klaviyo-axi coupons list --limit 20
  klaviyo-axi coupons codes --coupon-id 10OFF --status UNASSIGNED
  klaviyo-axi coupons code create --coupon-id 10OFF --code SAVE10 --confirm
  klaviyo-axi coupons codes bulk-create --payload '[{"type":"coupon-code","attributes":{"unique_code":"A1"},"relationships":{"coupon":{"data":{"type":"coupon","id":"10OFF"}}}}]' --confirm`;

const LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  json: { type: "boolean" },
};const GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" }, full: { type: "boolean" } };

const CODES_LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  filter: { type: "string" },
  "coupon-id": { type: "string" },
  "profile-id": { type: "string" },
  status: { type: "string" },
  "expires-after": { type: "string" },
  "expires-before": { type: "string" },
  json: { type: "boolean" },
};

const CODE_STATUS = [
  "UNASSIGNED",
  "PROCESSING",
  "ASSIGNED_TO_PROFILE",
  "VERSION_NOT_ACTIVE",
  "DELETING",
  "USED",
] as const;

const ASSIGNER_USED = ["ALWAYS_ASSIGN", "ASSIGN_IF_EXPIRED", "NEVER_ASSIGN"] as const;
const ASSIGNER_UNUSED_EXPIRED = ["ALWAYS_ASSIGN", "NEVER_ASSIGN"] as const;

const COUPON_WRITE_FLAGS: Record<string, FlagDefinition> = {
  "external-id": { type: "string" },
  description: { type: "string" },
  "assigner-used": { type: "string" },
  "assigner-unused-expired": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const CODE_CREATE_FLAGS: Record<string, FlagDefinition> = {
  "coupon-id": { type: "string" },
  code: { type: "string" },
  "expires-at": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const CODE_UPDATE_FLAGS: Record<string, FlagDefinition> = {
  status: { type: "string" },
  "expires-at": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const DELETE_FLAGS: Record<string, FlagDefinition> = { confirm: { type: "boolean" }, json: { type: "boolean" } };

const BULK_FLAGS: Record<string, FlagDefinition> = {
  payload: { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

export async function couponsCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return couponsList(rest, ctx);
    case "get":
      return couponsGet(rest, ctx);
    case "codes":
      return codesDispatch(rest, ctx);
    case "code":
      return codeDispatch(rest, ctx);
    case "create":
      return couponsCreate(rest, ctx);
    case "update":
      return couponsUpdate(rest, ctx);
    case "delete":
      return couponsDelete(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: COUPONS_HELP };
    default:
      throw new AxiError(`unknown coupons subcommand: ${sub}`, "VALIDATION_ERROR", [
        "Run `klaviyo-axi coupons --help` to see subcommands",
      ]);
  }
}

function couponRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    external_id: asString(attrs["external_id"]),
    description: snippet(asString(attrs["description"]), 60),
  });
}

function codeRow(row: Record<string, unknown>): Record<string, unknown> {
  const attrs = attributesOf(row);
  return compact({
    id: asString(row["id"]),
    unique_code: asString(attrs["unique_code"]),
    status: asString(attrs["status"]),
    expires_at: asString(attrs["expires_at"]),
    coupon_id: relationshipId(row, "coupon"),
  });
}

// ---------------------------------------------------------------------------
// reads
// ---------------------------------------------------------------------------

async function couponsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi coupons list";
  const { values } = parseFlags(args, commandPath, LIST_FLAGS);
  const page = resolvePagination(values);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", "/api/coupons", { query: paginationQuery(page) });
  const rows = resourceRows(payload).map(couponRow);
  const out = listEnvelope("coupons", rows, payload, page, "0 coupons", [
    "Run `klaviyo-axi coupons codes <id>` to browse a coupon's codes",
    "Run `klaviyo-axi coupons create --external-id ... --confirm` to add one",
  ]);
  return renderResult(out, json);
}

async function couponsGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi coupons get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const full = values["full"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/coupons/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no coupon found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi coupons list` to browse",
    ]);
  }
  const attrs = attributesOf(row);
  const description = asString(attrs["description"]);
  const shown = description === undefined || full ? description : truncateText(description, 400).value;
  const wasTruncated = description !== undefined && !full && description.length > 400;
  const assigner = asRecord(attrs["assigner_configuration"]);
  const out = compact({
    coupon: compact({
      id: asString(row["id"]),
      external_id: asString(attrs["external_id"]),
      description: shown,
      assigner_used: asString(assigner?.["used"]),
      assigner_unused_expired: asString(assigner?.["unused_expired"]),
    }),
    coupon_code_ids: relationshipIds(row, "coupon-codes"),
    help: [
      ...truncationHint(wasTruncated ? 1 : 0),
      "Run `klaviyo-axi coupons codes <id>` to browse its codes",
      "Run `klaviyo-axi coupons code create --coupon-id <id> --code ... --confirm` to add a code",
    ],
  });
  return renderResult(out, json);
}

async function codesDispatch(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  if (args[0] === "bulk-create") {
    return codesBulkCreate(args.slice(1), ctx);
  }
  const commandPath = "klaviyo-axi coupons codes";
  const { values, positionals } = parseFlags(args, commandPath, CODES_LIST_FLAGS);
  const couponIdArg = positionals[0];
  forbidExtraPositionals(positionals, 1, commandPath);
  const page = resolvePagination(values);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  // `coupons codes <id>` uses the coupon-scoped endpoint; `--coupon-id`
  // filters the flat /api/coupon-codes collection.
  if (couponIdArg !== undefined && couponIdArg.trim().length > 0 && requireString(values, "coupon-id", commandPath) !== undefined) {
    throw new AxiError("scope with either the positional <id> or --coupon-id, not both", "VALIDATION_ERROR");
  }
  const scopedCouponId =
    couponIdArg !== undefined && couponIdArg.trim().length > 0 ? couponIdArg.trim() : undefined;
  const filterCouponId = requireString(values, "coupon-id", commandPath);
  const profileId = requireString(values, "profile-id", commandPath);
  const status = oneOf(values, "status", CODE_STATUS);
  const expiresAfter = requireString(values, "expires-after", commandPath);
  const expiresBefore = requireString(values, "expires-before", commandPath);
  const rawFilter = requireString(values, "filter", commandPath);

  const filter = mergeFilters(
    rawFilter,
    andFilters([
      filterCouponId !== undefined ? filterEquals("coupon.id", filterCouponId) : undefined,
      profileId !== undefined ? filterEquals("profile.id", profileId) : undefined,
      status !== undefined ? filterEquals("status", status) : undefined,
      expiresAfter !== undefined
        ? filterCompare("greater-or-equal", "expires_at", toDateTime(expiresAfter, "expires-after"))
        : undefined,
      expiresBefore !== undefined
        ? filterCompare("less-or-equal", "expires_at", toDateTime(expiresBefore, "expires-before"))
        : undefined,
    ]),
  );

  const path =
    scopedCouponId !== undefined
      ? `/api/coupons/${encodeURIComponent(scopedCouponId)}/coupon-codes`
      : "/api/coupon-codes";
  const payload = await ctx.client.request("GET", path, {
    query: { ...paginationQuery(page), filter },
  });
  const rows = resourceRows(payload).map(codeRow);
  const out = listEnvelope("codes", rows, payload, page, "0 coupon codes", [
    "Run `klaviyo-axi coupons code get <id>` for one code",
    "Run `klaviyo-axi coupons codes --status UNASSIGNED` to see unassigned codes",
  ]);
  return renderResult(out, json);
}

async function codeDispatch(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const action = args[0];
  const rest = args.slice(1);
  switch (action) {
    case "get":
      return codeGet(rest, ctx);
    case "create":
      return codeCreate(rest, ctx);
    case "update":
      return codeUpdate(rest, ctx);
    case "delete":
      return codeDelete(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: COUPONS_HELP };
    default:
      throw new AxiError(`unknown coupons code subcommand: ${action}`, "VALIDATION_ERROR", [
        "Valid: get, create, update, delete",
      ]);
  }
}

async function codeGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi coupons code get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/coupon-codes/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no coupon code found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi coupons codes` to browse",
    ]);
  }
  const attrs = attributesOf(row);
  const out = compact({
    code: compact({
      id: asString(row["id"]),
      unique_code: asString(attrs["unique_code"]),
      status: asString(attrs["status"]),
      expires_at: asString(attrs["expires_at"]),
    }),
    coupon_id: relationshipId(row, "coupon"),
    profile_id: relationshipId(row, "profile"),
    help: [
      "Run `klaviyo-axi coupons code update <id> --status ... --confirm` to change status",
      "Run `klaviyo-axi coupons get <coupon-id>` for the parent coupon",
    ],
  });
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// writes: coupons
// ---------------------------------------------------------------------------

function assignerConfiguration(
  values: FlagValues,
  commandPath: string,
): Record<string, string> | undefined {
  const used = oneOf(values, "assigner-used", ASSIGNER_USED);
  const unusedExpired = oneOf(values, "assigner-unused-expired", ASSIGNER_UNUSED_EXPIRED);
  if (used === undefined && unusedExpired === undefined) return undefined;
  if (used === undefined || unusedExpired === undefined) {
    throw new AxiError(
      "assigner configuration needs both --assigner-used and --assigner-unused-expired",
      "VALIDATION_ERROR",
      [`Run \`${commandPath} --help\` for allowed values`],
    );
  }
  return { used, unused_expired: unusedExpired };
}

async function couponsCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi coupons create";
  const { values } = parseFlags(args, commandPath, COUPON_WRITE_FLAGS);
  const externalId = requireString(values, "external-id", commandPath);
  const description = requireString(values, "description", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (externalId === undefined) {
    throw new AxiError("coupons create requires --external-id (the coupon identifier, e.g. 10OFF)", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  const assigner = assignerConfiguration(values, commandPath);
  requireConfirm(values, commandPath, `create coupon "${externalId}"`);

  const payload = await ctx.client.request("POST", "/api/coupons", {
    body: {
      data: {
        type: "coupon",
        attributes: compact({ external_id: externalId, description, assigner_configuration: assigner }),
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    external_id: externalId,
    help: [
      "Run `klaviyo-axi coupons code create --coupon-id <id> --code ... --confirm` to add codes",
      "Run `klaviyo-axi coupons get <id>` to verify",
    ],
  });
  return renderResult(out, json);
}

async function couponsUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi coupons update";
  const { values, positionals } = parseFlags(args, commandPath, COUPON_WRITE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const description = requireString(values, "description", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const assigner = assignerConfiguration(values, commandPath);
  if (description === undefined && assigner === undefined) {
    throw new AxiError("coupons update requires --description and/or assigner flags", "VALIDATION_ERROR");
  }
  requireConfirm(values, commandPath, `update coupon ${id}`);

  const payload = await ctx.client.request("PATCH", `/api/coupons/${encodeURIComponent(id)}`, {
    body: {
      data: { type: "coupon", id, attributes: compact({ description, assigner_configuration: assigner }) },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    updated: id,
    external_id: asString(attributesOf(row)["external_id"]),
    help: ["Run `klaviyo-axi coupons get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function couponsDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi coupons delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete coupon ${id} (its codes stop working)`);

  await ctx.client.request("DELETE", `/api/coupons/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi coupons list` to verify"],
  });
  return renderResult(out, json);
}

// ---------------------------------------------------------------------------
// writes: coupon codes
// ---------------------------------------------------------------------------

async function codeCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi coupons code create";
  const { values } = parseFlags(args, commandPath, CODE_CREATE_FLAGS);
  const couponId = requireString(values, "coupon-id", commandPath);
  const code = requireString(values, "code", commandPath);
  const expiresAt = requireString(values, "expires-at", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (couponId === undefined || code === undefined) {
    throw new AxiError("coupons code create requires --coupon-id <id> and --code <c>", "VALIDATION_ERROR", [
      `Run \`${commandPath} --help\` for usage`,
    ]);
  }
  requireConfirm(values, commandPath, `create coupon code "${code}" on coupon ${couponId}`);

  const payload = await ctx.client.request("POST", "/api/coupon-codes", {
    body: {
      data: {
        type: "coupon-code",
        attributes: compact({
          unique_code: code,
          expires_at: expiresAt !== undefined ? toDateTime(expiresAt, "expires-at") : undefined,
        }),
        relationships: { coupon: { data: { type: "coupon", id: couponId } } },
      },
    },
  });
  const row = resourceRow(payload);
  const out = compact({
    created: asString(row?.["id"]) ?? "ok",
    unique_code: code,
    coupon: couponId,
    help: ["Run `klaviyo-axi coupons code get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function codeUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi coupons code update";
  const { values, positionals } = parseFlags(args, commandPath, CODE_UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const status = oneOf(values, "status", CODE_STATUS);
  const expiresAt = requireString(values, "expires-at", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (status === undefined && expiresAt === undefined) {
    throw new AxiError("coupons code update requires --status and/or --expires-at", "VALIDATION_ERROR");
  }
  requireConfirm(values, commandPath, `update coupon code ${id} (changes the discount a real customer may redeem)`);

  await ctx.client.request("PATCH", `/api/coupon-codes/${encodeURIComponent(id)}`, {
    body: {
      data: {
        type: "coupon-code",
        id,
        attributes: compact({
          status,
          expires_at: expiresAt !== undefined ? toDateTime(expiresAt, "expires-at") : undefined,
        }),
      },
    },
  });
  const out = compact({
    updated: id,
    help: ["Run `klaviyo-axi coupons code get <id>` to verify"],
  });
  return renderResult(out, json);
}

async function codeDelete(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi coupons code delete";
  const { values, positionals } = parseFlags(args, commandPath, DELETE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  requireConfirm(values, commandPath, `permanently delete coupon code ${id}`);

  await ctx.client.request("DELETE", `/api/coupon-codes/${encodeURIComponent(id)}`);
  const out = compact({
    deleted: id,
    help: ["Run `klaviyo-axi coupons codes` to verify"],
  });
  return renderResult(out, json);
}

async function codesBulkCreate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi coupons codes bulk-create";
  const { values } = parseFlags(args, commandPath, BULK_FLAGS);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  const payload = parseJsonArrayFlag(values, "payload");
  if (payload === undefined || payload.length === 0) {
    throw new AxiError(
      "codes bulk-create requires --payload <json array of coupon-code resources>",
      "VALIDATION_ERROR",
      [
        `Shape: [{"type":"coupon-code","attributes":{"unique_code":"A1"},`,
        `"relationships":{"coupon":{"data":{"type":"coupon","id":"<id>"}}}}]`,
      ],
    );
  }
  const entries = payload.map((entry) => {
    if (!isRecord(entry)) {
      throw new AxiError("--payload entries must be JSON:API resource objects", "VALIDATION_ERROR");
    }
    const attrs = asRecord(entry["attributes"]);
    const uniqueCode = asString(attrs?.["unique_code"]);
    if (uniqueCode === undefined) {
      throw new AxiError("every --payload entry requires attributes.unique_code", "VALIDATION_ERROR");
    }
    const couponId = asString(
      asRecord(asRecord(asRecord(entry["relationships"])?.["coupon"])?.["data"])?.["id"],
    );
    if (couponId === undefined) {
      throw new AxiError(
        "every --payload entry requires relationships.coupon.data.id",
        "VALIDATION_ERROR",
        [`Shape: {"type":"coupon-code","attributes":{"unique_code":"A1"},"relationships":{"coupon":{"data":{"type":"coupon","id":"<id>"}}}}`],
      );
    }
    const expiresAt = asString(attrs?.["expires_at"]);
    return {
      type: "coupon-code",
      attributes: compact({
        unique_code: uniqueCode,
        expires_at: expiresAt !== undefined ? toDateTime(expiresAt, "payload") : undefined,
      }),
      relationships: { coupon: { data: { type: "coupon", id: couponId } } },
    };
  });
  requireConfirm(
    values,
    commandPath,
    `submit an async job to create ${entries.length} coupon code${entries.length > 1 ? "s" : ""} in your live Klaviyo account`,
  );

  const response = await ctx.client.request("POST", "/api/coupon-code-bulk-create-jobs", {
    body: {
      data: { type: "coupon-code-bulk-create-job", attributes: { "coupon-codes": { data: entries } } },
    },
  });
  const row = resourceRow(response);
  const jobId = asString(row?.["id"]);
  const out = compact({
    job: jobId ?? "submitted",
    status: asString(attributesOf(row)["status"]) ?? "queued",
    total_count: entries.length,
    help: [
      jobId !== undefined
        ? `Poll: klaviyo-axi api get api/coupon-code-bulk-create-jobs/${jobId}`
        : "Bulk jobs are async; poll api/coupon-code-bulk-create-jobs",
    ],
  });
  return renderResult(out, json);
}
