/**
 * Klaviyo JSON:API plumbing shared by every command: cursor pagination,
 * filter construction, and list envelopes.
 *
 * Klaviyo pages with `page[cursor]` (default 20, max 100 on most endpoints)
 * and returns `links.next` carrying the next cursor. Filters use Klaviyo's
 * JSON:API filter language (`equals(email,"a@b.com")`, `any(id,["x","y"])`,
 * `greater-than(created,"2026-01-01T00:00:00Z")`), ANDed with commas inside
 * one `--filter` value. Convenience flags here build that syntax so agents
 * never have to quote it; raw `--filter` passes through for everything else.
 */

import { AxiError } from "axi-sdk-js";
import type { FlagDefinition, FlagValues } from "./args.js";
import { optionalInt } from "./args.js";
import { asRecord, asRecordArray, asString } from "./coerce.js";

export const KLAVIYO_PAGE_MAX = 100;

export const PAGINATION_FLAGS: Record<string, FlagDefinition> = {
  limit: { type: "string" },
  cursor: { type: "string" },
};

export const CURSOR_PAGINATION_HELP = `  --limit <n>          page size (default 20, max 100)
  --cursor <cursor>    next-page cursor from a previous run's help[]`;

/** Common list-query passthrough flags for endpoints that support them. */
export const QUERY_FLAGS: Record<string, FlagDefinition> = {
  filter: { type: "string" },
  sort: { type: "string" },
  fields: { type: "string" },
  include: { type: "string" },
};

export const QUERY_FLAGS_HELP = `  --filter <expr>      raw Klaviyo filter, e.g. 'equals(email,"a@b.com")'
  --sort <field>       sort field (prefix - for descending)
  --fields <a,b,c>     sparse fieldset for the primary type
  --include <a,b>      side-load related resources`;

export interface ResolvedPagination {
  pageSize: number;
  cursor?: string;
}

export function resolvePagination(
  values: FlagValues,
  defaults: { pageSize?: number; max?: number } = {},
): ResolvedPagination {
  const max = defaults.max ?? KLAVIYO_PAGE_MAX;
  const pageSize = optionalInt(values, "limit", { min: 1, max }) ?? defaults.pageSize ?? 20;
  const cursor = typeof values["cursor"] === "string" ? (values["cursor"] as string) : undefined;
  return { pageSize, cursor };
}

/** Query params for a paginated Klaviyo list request. */
export function paginationQuery(page: ResolvedPagination): Record<string, string | number | undefined> {
  return {
    "page[size]": page.pageSize,
    "page[cursor]": page.cursor,
  };
}

/** Extract the next-page cursor from a JSON:API `links.next` URL. */
export function nextCursor(payload: Record<string, unknown> | null): string | undefined {
  const links = asRecord(payload?.["links"]);
  const next = asString(links?.["next"]);
  if (next === undefined) return undefined;
  try {
    const url = new URL(next);
    const cursor = url.searchParams.get("page[cursor]");
    return cursor === null || cursor === "" ? undefined : cursor;
  } catch {
    return undefined;
  }
}

/** JSON:API primary data as a row array (empty for single-resource payloads). */
export function resourceRows(payload: Record<string, unknown> | null): Array<Record<string, unknown>> {
  return asRecordArray(payload?.["data"]);
}

/** JSON:API primary data as a single resource (undefined for list payloads). */
export function resourceRow(payload: Record<string, unknown> | null): Record<string, unknown> | undefined {
  const direct = asRecord(payload?.["data"]);
  if (direct !== undefined) return direct;
  // Defensive: a few endpoints wrap single resources in an array.
  return asRecordArray(payload?.["data"])[0];
}

/** Included (side-loaded) resources by "type/id". */
export function includedMap(payload: Record<string, unknown> | null): Map<string, Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>();
  for (const row of asRecordArray(payload?.["included"])) {
    const type = asString(row["type"]);
    const id = asString(row["id"]);
    if (type !== undefined && id !== undefined) map.set(`${type}/${id}`, row);
  }
  return map;
}

/** Pick a related resource id out of `relationships.<name>.data.id`. */
export function relationshipId(row: Record<string, unknown>, name: string): string | undefined {
  const rel = asRecord(asRecord(row["relationships"])?.[name]);
  return asString(asRecord(rel?.["data"])?.["id"]);
}

/** Pick related resource ids out of `relationships.<name>.data[].id`. */
export function relationshipIds(row: Record<string, unknown>, name: string): string[] {
  const rel = asRecord(asRecord(row["relationships"])?.[name]);
  return asRecordArray(rel?.["data"])
    .map((entry) => asString(entry["id"]))
    .filter((id): id is string => id !== undefined);
}

/** attributes of a JSON:API row, tolerating missing/odd shapes. */
export function attributesOf(row: Record<string, unknown> | undefined): Record<string, unknown> {
  return asRecord(row?.["attributes"]) ?? {};
}

/**
 * Shared list envelope: count + rows + cursor hint in `help[]`
 * (AXI principles 4, 5, 9). Returns fields to merge into the command's
 * output object. When rows fill the whole page and a next link exists the
 * count is annotated (`20+`) so agents know more data exists.
 */
export function listEnvelope(
  key: string,
  rows: unknown[],
  payload: Record<string, unknown> | null,
  page: ResolvedPagination,
  emptyMessage: string,
  extraHelp: string[] = [],
): Record<string, unknown> {
  const cursor = nextCursor(payload);
  const more = cursor !== undefined;
  const out: Record<string, unknown> = {};
  out["count"] = more ? `${rows.length}+` : rows.length;
  out[key] = rows;
  const help: string[] = [];
  if (rows.length === 0) {
    out["result"] = emptyMessage;
  } else if (more) {
    help.push(`next page: rerun with --cursor ${cursor}`);
  }
  out["help"] = [...help, ...extraHelp];
  return out;
}

// ---------------------------------------------------------------------------
// Filter builders
// ---------------------------------------------------------------------------

export function quoteFilterValue(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function filterEquals(field: string, value: string): string {
  return `equals(${field},${quoteFilterValue(value)})`;
}

export function filterAny(field: string, values: string[]): string | undefined {
  if (values.length === 0) return undefined;
  return `any(${field},[${values.map(quoteFilterValue).join(",")}])`;
}

export function filterCompare(
  op: "greater-than" | "greater-or-equal" | "less-than" | "less-or-equal",
  field: string,
  value: string,
): string {
  return `${op}(${field},${quoteFilterValue(value)})`;
}

/** AND multiple filter expressions with Klaviyo's comma syntax. */
export function andFilters(parts: Array<string | undefined>): string | undefined {
  const present = parts.filter((part): part is string => part !== undefined);
  if (present.length === 0) return undefined;
  return present.join(",");
}

/**
 * Accept `YYYY-MM-DD` or a full RFC 3339 datetime; always emit RFC 3339 as
 * Klaviyo requires. Bare dates become midnight UTC.
 */
export function toDateTime(raw: string, flagName: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return `${raw}T00:00:00Z`;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(raw)) {
    return raw;
  }
  throw new AxiError(
    `--${flagName} requires YYYY-MM-DD or an RFC 3339 datetime, got: ${raw}`,
    "VALIDATION_ERROR",
  );
}

/** Combine a raw `--filter` with built convenience filters (both ANDed). */
export function mergeFilters(raw: string | undefined, built: string | undefined): string | undefined {
  return andFilters([raw, built]);
}
