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
  splitCsv,
  type FlagDefinition,
  type FlagValues,
} from "../lib/args.js";
import { asRecord, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import {
  attributesOf,
  CURSOR_PAGINATION_HELP,
  filterAny,
  filterEquals,
  listEnvelope,
  mergeFilters,
  andFilters,
  paginationQuery,
  PAGINATION_FLAGS,
  QUERY_FLAGS,
  QUERY_FLAGS_HELP,
  resolvePagination,
  resourceRow,
  resourceRows,
} from "../lib/jsonapi.js";
import { snippet, truncateText, truncationHint } from "../lib/truncate.js";
import type { CommandContext } from "../context.js";

export const REVIEWS_HELP = `klaviyo-axi reviews - product reviews (read + moderate)

subcommands (read):
  reviews list                        browse reviews (item/rating/status filters)
  reviews get <id>                    one review: rating, content, author, product

subcommands (write, require --confirm):
  reviews update <id> --status <s>    moderate a review
    statuses: published, unpublished, featured, pending, rejected
    rejected also needs --rejection-reason:
      other, fake, false_or_misleading, private_information,
      profanity_or_inappropriate, unrelated
    --status-explanation is optional free text when the reason is "other"

common list flags:
${CURSOR_PAGINATION_HELP}
${QUERY_FLAGS_HELP}

examples:
  klaviyo-axi reviews list --status pending --limit 20
  klaviyo-axi reviews list --item-id ITEM1 --rating 5
  klaviyo-axi reviews update REV1 --status published --confirm
  klaviyo-axi reviews update REV1 --status rejected --rejection-reason fake --confirm`;

const LIST_FLAGS: Record<string, FlagDefinition> = {
  ...PAGINATION_FLAGS,
  ...QUERY_FLAGS,
  ids: { type: "string" },
  "item-id": { type: "string" },
  rating: { type: "string" },
  status: { type: "string" },
  verified: { type: "string" },
  json: { type: "boolean" },
};

const GET_FLAGS: Record<string, FlagDefinition> = { json: { type: "boolean" }, full: { type: "boolean" } };

const UPDATE_FLAGS: Record<string, FlagDefinition> = {
  status: { type: "string" },
  "rejection-reason": { type: "string" },
  "status-explanation": { type: "string" },
  confirm: { type: "boolean" },
  json: { type: "boolean" },
};

const REVIEW_STATUS = ["published", "unpublished", "featured", "pending", "rejected"] as const;
/** `all` is additionally accepted as a list filter value per the spec. */
const REVIEW_LIST_STATUS = [...REVIEW_STATUS, "all"] as const;
const REJECTION_REASONS = [
  "other",
  "fake",
  "false_or_misleading",
  "private_information",
  "profanity_or_inappropriate",
  "unrelated",
] as const;

export async function reviewsCommand(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const sub = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case "list":
      return reviewsList(rest, ctx);
    case "get":
      return reviewsGet(rest, ctx);
    case "update":
      return reviewsUpdate(rest, ctx);
    case undefined:
    case "--help":
    case "help":
      return { help_text: REVIEWS_HELP };
    default:
      throw new AxiError(`unknown reviews subcommand: ${sub}`, "VALIDATION_ERROR", [
        "Valid: list, get, update",
      ]);
  }
}

/** Reviews carry status as an object ({value, rejection_reason?}); flatten it. */
function statusValue(attrs: Record<string, unknown>): string | undefined {
  return asString(asRecord(attrs["status"])?.["value"]);
}

function optionalInt(values: FlagValues, name: string): number | undefined {
  const raw = values[name];
  if (raw === undefined) return undefined;
  if (typeof raw !== "string" || !/^\d+$/.test(raw.trim())) {
    throw new AxiError(`--${name} requires an integer, got: ${raw}`, "VALIDATION_ERROR");
  }
  return Number(raw.trim());
}

function optionalBool(values: FlagValues, name: string): boolean | undefined {
  const raw = values[name];
  if (raw === undefined) return undefined;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new AxiError(`--${name} must be true or false, got: ${raw}`, "VALIDATION_ERROR");
}

async function reviewsList(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi reviews list";
  const { values } = parseFlags(args, commandPath, LIST_FLAGS);
  const page = resolvePagination(values);
  const ids = splitCsv(values["ids"] as string | undefined);
  const itemId = requireString(values, "item-id", commandPath);
  const rating = optionalInt(values, "rating");
  const status = oneOf(values, "status", REVIEW_LIST_STATUS);
  const verified = optionalBool(values, "verified");
  const rawFilter = requireString(values, "filter", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const filter = mergeFilters(
    rawFilter,
    andFilters([
      filterAny("id", ids),
      itemId !== undefined ? filterEquals("item.id", itemId) : undefined,
      rating !== undefined ? `equals(rating,${rating})` : undefined,
      status !== undefined ? filterEquals("status", status) : undefined,
      verified !== undefined ? `equals(verified,${verified})` : undefined,
    ]),
  );
  const payload = await ctx.client.request("GET", "/api/reviews", {
    query: {
      ...paginationQuery(page),
      filter,
      sort: requireString(values, "sort", commandPath),
    },
  });
  const rows = resourceRows(payload).map((row) => {
    const attrs = attributesOf(row);
    return compact({
      id: asString(row["id"]),
      rating: typeof attrs["rating"] === "number" ? attrs["rating"] : undefined,
      title: snippet(asString(attrs["title"]), 48),
      status: statusValue(attrs),
      created: asString(attrs["created"]),
    });
  });
  const out = listEnvelope("reviews", rows, payload, page, "0 reviews", [
    "Run `klaviyo-axi reviews get <id>` for the full review",
    "Run `klaviyo-axi reviews update <id> --status ... --confirm` to moderate",
  ]);
  return renderResult(out, json);
}

async function reviewsGet(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi reviews get";
  const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const full = values["full"] === true;
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);

  const payload = await ctx.client.request("GET", `/api/reviews/${encodeURIComponent(id)}`);
  const row = resourceRow(payload);
  if (row === undefined) {
    throw new AxiError(`no review found with id ${id}`, "NOT_FOUND", [
      "Run `klaviyo-axi reviews list` to browse",
    ]);
  }
  const attrs = attributesOf(row);
  const content = asString(attrs["content"]);
  const shown = content === undefined || full ? content : truncateText(content, 400).value;
  const wasTruncated = content !== undefined && !full && content.length > 400;
  const product = asRecord(attrs["product"]);
  const status = asRecord(attrs["status"]);
  const rejection = asRecord(status?.["rejection_reason"]);
  const out = compact({
    review: compact({
      id: asString(row["id"]),
      rating: typeof attrs["rating"] === "number" ? attrs["rating"] : undefined,
      title: asString(attrs["title"]),
      content: shown,
      status: asString(status?.["value"]),
      rejection_reason: asString(rejection?.["reason"]),
      author: asString(attrs["author"]),
      review_type: asString(attrs["review_type"]),
      verified: typeof attrs["verified"] === "boolean" ? attrs["verified"] : undefined,
      product: asString(product?.["name"]),
      product_url: asString(product?.["url"]),
      created: asString(attrs["created"]),
      updated: asString(attrs["updated"]),
    }),
    help: [
      ...truncationHint(wasTruncated ? 1 : 0),
      "Run `klaviyo-axi reviews update <id> --status ... --confirm` to moderate",
    ],
  });
  return renderResult(out, json);
}

async function reviewsUpdate(args: string[], ctx: CommandContext): Promise<AxiRenderable> {
  const commandPath = "klaviyo-axi reviews update";
  const { values, positionals } = parseFlags(args, commandPath, UPDATE_FLAGS);
  const id = requirePositional(positionals, 0, "id", commandPath);
  forbidExtraPositionals(positionals, 1, commandPath);
  const status = oneOf(values, "status", REVIEW_STATUS);
  const rejectionReason = oneOf(values, "rejection-reason", REJECTION_REASONS);
  const statusExplanation = requireString(values, "status-explanation", commandPath);
  const json = values["json"] === true;
  requireApiKey(ctx, commandPath);
  if (status === undefined) {
    throw new AxiError("reviews update requires --status", "VALIDATION_ERROR", [
      `Valid statuses: ${REVIEW_STATUS.join(", ")}`,
    ]);
  }
  if (status !== "rejected" && (rejectionReason !== undefined || statusExplanation !== undefined)) {
    throw new AxiError("--rejection-reason only applies to --status rejected", "VALIDATION_ERROR");
  }
  if (status === "rejected" && rejectionReason === undefined) {
    throw new AxiError("--status rejected also requires --rejection-reason", "VALIDATION_ERROR", [
      `Valid reasons: ${REJECTION_REASONS.join(", ")}`,
    ]);
  }
  if (statusExplanation !== undefined && rejectionReason !== "other") {
    throw new AxiError("--status-explanation only applies to --rejection-reason other", "VALIDATION_ERROR");
  }
  requireConfirm(
    values,
    commandPath,
    `moderate review ${id}: set status to ${status}${rejectionReason !== undefined ? ` (${rejectionReason})` : ""} — this changes what is publicly displayed for a customer's review`,
  );

  const statusObject = compact({
    value: status,
    rejection_reason:
      rejectionReason !== undefined
        ? compact({ reason: rejectionReason, status_explanation: statusExplanation })
        : undefined,
  });
  const payload = await ctx.client.request("PATCH", `/api/reviews/${encodeURIComponent(id)}`, {
    body: { data: { type: "review", id, attributes: { status: statusObject } } },
  });
  const row = resourceRow(payload);
  const updated = statusValue(attributesOf(row)) ?? status;
  const out = compact({
    updated: id,
    status: updated,
    help: ["Run `klaviyo-axi reviews get <id>` to verify"],
  });
  return renderResult(out, json);
}
