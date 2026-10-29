import { AxiError } from "axi-sdk-js";
import { renderResult } from "../lib/output.js";
import { forbidExtraPositionals, parseFlags, parseJsonArrayFlag, parseJsonObjectFlag, requireConfirm, requirePositional, requireString, } from "../lib/args.js";
import { asNumber, asRecord, asString, compact } from "../lib/coerce.js";
import { requireApiKey } from "../lib/auth.js";
import { snippet, truncateText, truncationHint } from "../lib/truncate.js";
import { attributesOf, CURSOR_PAGINATION_HELP, filterCompare, filterEquals, includedMap, listEnvelope, mergeFilters, andFilters, paginationQuery, PAGINATION_FLAGS, QUERY_FLAGS, QUERY_FLAGS_HELP, quoteFilterValue, relationshipId, resolvePagination, resourceRow, resourceRows, toDateTime, } from "../lib/jsonapi.js";
export const EVENTS_HELP = `klaviyo-axi events - browse and track metric events

subcommands (read):
  events list                 browse events (metric/profile/time filters)
  events get <id>             one event with metric name and properties

subcommands (write, require --confirm):
  events create --metric-name <m> --profile-id <id> [--profile-email <e>]
                              track one event (can trigger live flows)
  events bulk-create --events <json-array>
                              track many events in one async job

events list filters:
  --metric-id <id>            equals(metric_id,"x")
  --profile-id <id>           equals(profile_id,"x")
  --since <datetime>          greater-or-equal(datetime,...) (YYYY-MM-DD ok)
  --until <datetime>          less-or-equal(datetime,...)
  --filter <expr>             raw filter, e.g. 'equals(properties.Brand,"X")'

creating events:
  --metric-name               metric name (created per API key if new)
  --profile-id / --profile-email
                              exactly one required; email resolves to an id
  --properties <json>         event properties object
  --time <rfc3339>            when it occurred (defaults to now)
  --value <n> [--value-currency <c>]
                              monetary value, e.g. 9.99 USD
  --unique-id <u>             dedupe key (else one event/profile/second)
  --backfill true             record WITHOUT triggering flows

common list flags:
${CURSOR_PAGINATION_HELP}
${QUERY_FLAGS_HELP}

examples:
  klaviyo-axi events list --metric-id MET123 --since 2026-01-01 --limit 50
  klaviyo-axi events list --profile-id PRIJ --filter 'equals(properties.Brand,"Kids Book")'
  klaviyo-axi events create --metric-name "Viewed Product" --profile-id PRIJ \\
      --properties '{"ProductID": 1111}' --confirm
  klaviyo-axi events bulk-create --events '[{"profile_id":"PRIJ",\\
"metric_name":"Viewed Product","properties":{"ProductID":1111}}]' --confirm`;
const LIST_FLAGS = {
    ...PAGINATION_FLAGS,
    ...QUERY_FLAGS,
    "metric-id": { type: "string" },
    "profile-id": { type: "string" },
    since: { type: "string" },
    until: { type: "string" },
    json: { type: "boolean" },
};
const GET_FLAGS = {
    full: { type: "boolean" },
    json: { type: "boolean" },
};
const CREATE_FLAGS = {
    "metric-name": { type: "string" },
    "profile-id": { type: "string" },
    "profile-email": { type: "string" },
    properties: { type: "string" },
    time: { type: "string" },
    value: { type: "string" },
    "value-currency": { type: "string" },
    "unique-id": { type: "string" },
    backfill: { type: "string" },
    confirm: { type: "boolean" },
    json: { type: "boolean" },
};
const BULK_CREATE_FLAGS = {
    events: { type: "string" },
    confirm: { type: "boolean" },
    json: { type: "boolean" },
};
export async function eventsCommand(args, ctx) {
    const sub = args[0];
    const rest = args.slice(1);
    switch (sub) {
        case "list":
            return eventsList(rest, ctx);
        case "get":
            return eventsGet(rest, ctx);
        case "create":
            return eventsCreate(rest, ctx);
        case "bulk-create":
            return eventsBulkCreate(rest, ctx);
        case undefined:
        case "--help":
        case "help":
            return { help_text: EVENTS_HELP };
        default:
            throw new AxiError(`unknown events subcommand: ${sub}`, "VALIDATION_ERROR", ["Run `klaviyo-axi events --help` to see subcommands"]);
    }
}
// ---------------------------------------------------------------------------
// reads
// ---------------------------------------------------------------------------
async function eventsList(args, ctx) {
    const commandPath = "klaviyo-axi events list";
    const { values } = parseFlags(args, commandPath, LIST_FLAGS);
    const page = resolvePagination(values, { max: 1000 }); // events alone allows up to 1000
    const metricId = requireString(values, "metric-id", commandPath);
    const profileId = requireString(values, "profile-id", commandPath);
    const since = requireString(values, "since", commandPath);
    const until = requireString(values, "until", commandPath);
    const rawFilter = requireString(values, "filter", commandPath);
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    const built = mergeFilters(rawFilter, andFilters([
        metricId !== undefined ? filterEquals("metric_id", metricId) : undefined,
        profileId !== undefined ? filterEquals("profile_id", profileId) : undefined,
        since !== undefined ? filterCompare("greater-or-equal", "datetime", toDateTime(since, "since")) : undefined,
        until !== undefined ? filterCompare("less-or-equal", "datetime", toDateTime(until, "until")) : undefined,
    ]));
    const payload = await ctx.client.request("GET", "/api/events", {
        query: {
            ...paginationQuery(page),
            filter: built,
            sort: requireString(values, "sort", commandPath),
            fields: requireString(values, "fields", commandPath),
            include: requireString(values, "include", commandPath),
        },
    });
    const included = includedMap(payload);
    const rows = resourceRows(payload).map((row) => {
        const attrs = attributesOf(row);
        const rowMetricId = relationshipId(row, "metric");
        const metricResource = rowMetricId !== undefined ? included.get(`metric/${rowMetricId}`) : undefined;
        return compact({
            id: asString(row["id"]),
            metric: asString(attributesOf(metricResource)["name"]) ?? rowMetricId,
            profile_id: relationshipId(row, "profile"),
            datetime: asString(attrs["datetime"]),
            properties: snippet(JSON.stringify(attrs["event_properties"] ?? {}), 60),
        });
    });
    const out = listEnvelope("events", rows, payload, page, "0 events", [
        "Run `klaviyo-axi events get <id>` for one event",
        "Add --include metric to show metric names in rows",
        "Run `klaviyo-axi events list --metric-id <id> --since 2026-01-01` to narrow",
    ]);
    return renderResult(out, json);
}
async function eventsGet(args, ctx) {
    const commandPath = "klaviyo-axi events get";
    const { values, positionals } = parseFlags(args, commandPath, GET_FLAGS);
    const id = requirePositional(positionals, 0, "id", commandPath);
    forbidExtraPositionals(positionals, 1, commandPath);
    const full = values["full"] === true;
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    const payload = await ctx.client.request("GET", `/api/events/${encodeURIComponent(id)}`, {
        query: { include: "metric" },
    });
    const row = resourceRow(payload);
    if (row === undefined) {
        throw new AxiError(`no event found with id ${id}`, "NOT_FOUND", [
            "Run `klaviyo-axi events list` to see events",
        ]);
    }
    const attrs = attributesOf(row);
    const metricId = relationshipId(row, "metric");
    const metricResource = metricId !== undefined ? includedMap(payload).get(`metric/${metricId}`) : undefined;
    const properties = attrs["event_properties"];
    const propertiesJson = properties === undefined ? undefined : JSON.stringify(properties);
    const truncated = propertiesJson !== undefined && propertiesJson.length > 600 && !full;
    const shownProperties = propertiesJson === undefined || truncated === false
        ? properties
        : truncateText(propertiesJson, 600).value;
    const out = compact({
        event: compact({
            id: asString(row["id"]),
            metric: asString(attributesOf(metricResource)["name"]) ?? metricId,
            profile_id: relationshipId(row, "profile"),
            datetime: asString(attrs["datetime"]),
            timestamp: attrs["timestamp"],
            properties: shownProperties,
        }),
        help: [
            "Run `klaviyo-axi events list --profile-id <id>` for this profile's history",
            ...truncationHint(truncated ? 1 : 0),
        ],
    });
    return renderResult(out, json);
}
// ---------------------------------------------------------------------------
// writes
// ---------------------------------------------------------------------------
/** Parse "true"/"false" flag text into a boolean (anything else fails loud). */
function flagBoolean(values, flagName, commandPath) {
    const raw = values[flagName];
    if (raw === undefined)
        return undefined;
    if (raw === "true")
        return true;
    if (raw === "false")
        return false;
    throw new AxiError(`--${flagName} must be true or false, got: ${raw}`, "VALIDATION_ERROR", [
        `Run \`${commandPath} --help\` for usage`,
    ]);
}
function flagNumber(values, flagName) {
    const raw = values[flagName];
    if (raw === undefined)
        return undefined;
    const n = Number(raw);
    if (typeof raw !== "string" || !Number.isFinite(n)) {
        throw new AxiError(`--${flagName} requires a number, got: ${raw}`, "VALIDATION_ERROR");
    }
    return n;
}
/**
 * Resolve an email to a profile id with one equals(email,...) list call.
 * Kept local (not imported from profiles.ts) to avoid a module cycle.
 * Only ever called AFTER the --confirm gate.
 */
async function resolveProfileIdByEmail(ctx, email, commandPath) {
    const payload = await ctx.client.request("GET", "/api/profiles", {
        query: { "page[size]": 1, filter: `equals(email,${quoteFilterValue(email)})` },
    });
    const row = resourceRows(payload)[0];
    const id = asString(row?.["id"]);
    if (id === undefined) {
        throw new AxiError(`no profile found with email ${email}`, "NOT_FOUND", [
            `${commandPath}: check the address, or pass --profile-id instead`,
        ]);
    }
    return id;
}
async function eventsCreate(args, ctx) {
    const commandPath = "klaviyo-axi events create";
    const { values } = parseFlags(args, commandPath, CREATE_FLAGS);
    const metricName = requireString(values, "metric-name", commandPath);
    if (metricName === undefined) {
        throw new AxiError("events create requires --metric-name <m>", "VALIDATION_ERROR");
    }
    const profileId = requireString(values, "profile-id", commandPath);
    const profileEmail = requireString(values, "profile-email", commandPath);
    if (profileId === undefined && profileEmail === undefined) {
        throw new AxiError("events create requires --profile-id or --profile-email", "VALIDATION_ERROR", [
            "Find profile ids with `klaviyo-axi profiles list`",
        ]);
    }
    const properties = parseJsonObjectFlag(values, "properties") ?? {};
    const time = requireString(values, "time", commandPath);
    const value = flagNumber(values, "value");
    const valueCurrency = requireString(values, "value-currency", commandPath);
    const uniqueId = requireString(values, "unique-id", commandPath);
    const backfill = flagBoolean(values, "backfill", commandPath);
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    requireConfirm(values, commandPath, `track a "${metricName}" event for profile ${profileId ?? profileEmail} (events feed analytics and can trigger live flows listening on this metric)`);
    // Email -> id resolution happens only after the confirm gate (AXI rule:
    // no network before the gate, including mutation lookups).
    const resolvedProfileId = profileId !== undefined ? profileId : await resolveProfileIdByEmail(ctx, profileEmail ?? "", commandPath);
    const payload = await ctx.client.request("POST", "/api/events", {
        body: {
            data: {
                type: "event",
                attributes: compact({
                    properties,
                    metric: { data: { type: "metric", attributes: { name: metricName } } },
                    profile: { data: compact({ type: "profile", id: resolvedProfileId }) },
                    time: time !== undefined ? toDateTime(time, "time") : undefined,
                    value,
                    value_currency: valueCurrency,
                    unique_id: uniqueId,
                    backfill,
                }),
            },
        },
    });
    const row = resourceRow(payload);
    const out = compact({
        created: asString(row?.["id"]) ?? "accepted",
        metric: metricName,
        profile_id: resolvedProfileId,
        help: [
            "Run `klaviyo-axi events list --metric-id <id> --since <date>` to see it",
            "Pass --backfill true when importing history so flows do not re-fire",
        ],
    });
    return renderResult(out, json);
}
function parseBulkEvents(raw, commandPath) {
    return raw.map((entry, index) => {
        if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
            throw new AxiError(`--events entry ${index} must be a JSON object`, "VALIDATION_ERROR");
        }
        const record = entry;
        const metricName = asString(record["metric_name"]);
        if (metricName === undefined) {
            throw new AxiError(`--events entry ${index} requires metric_name`, "VALIDATION_ERROR");
        }
        const profileId = asString(record["profile_id"]);
        const profileEmail = asString(record["profile_email"]);
        if (profileId === undefined && profileEmail === undefined) {
            throw new AxiError(`--events entry ${index} requires profile_id or profile_email`, "VALIDATION_ERROR");
        }
        const properties = record["properties"];
        if (properties !== undefined && (typeof properties !== "object" || properties === null || Array.isArray(properties))) {
            throw new AxiError(`--events entry ${index} properties must be a JSON object`, "VALIDATION_ERROR");
        }
        const value = asNumber(record["value"]);
        return {
            profile_id: profileId,
            profile_email: profileEmail,
            metric_name: metricName,
            properties: properties,
            time: asString(record["time"]),
            value,
            unique_id: asString(record["unique_id"]),
        };
    });
}
async function eventsBulkCreate(args, ctx) {
    const commandPath = "klaviyo-axi events bulk-create";
    const { values } = parseFlags(args, commandPath, BULK_CREATE_FLAGS);
    const rawEvents = parseJsonArrayFlag(values, "events");
    if (rawEvents === undefined || rawEvents.length === 0) {
        throw new AxiError("events bulk-create requires --events <json-array> (one object per event)", "VALIDATION_ERROR", [
            `Run \`${commandPath} --help\` for the entry shape`,
        ]);
    }
    const entries = parseBulkEvents(rawEvents, commandPath);
    const json = values["json"] === true;
    requireApiKey(ctx, commandPath);
    requireConfirm(values, commandPath, `track ${entries.length} event${entries.length > 1 ? "s" : ""} in one job (events feed analytics and can trigger live flows)`);
    // Group events per profile (the job body nests events under a profile).
    const groups = new Map();
    for (const entry of entries) {
        const key = entry.profile_id ?? entry.profile_email ?? "";
        let group = groups.get(key);
        if (group === undefined) {
            // Spec allows the profile identified by id or by attributes.email.
            const profile = entry.profile_id !== undefined
                ? { type: "profile", id: entry.profile_id }
                : { type: "profile", attributes: { email: entry.profile_email } };
            group = { profile, events: [] };
            groups.set(key, group);
        }
        group.events.push(entry);
    }
    const payload = await ctx.client.request("POST", "/api/event-bulk-create-jobs", {
        body: {
            data: {
                type: "event-bulk-create-job",
                attributes: {
                    "events-bulk-create": {
                        data: Array.from(groups.values()).map((group) => ({
                            type: "event-bulk-create",
                            attributes: {
                                profile: { data: group.profile },
                                events: {
                                    data: group.events.map((entry) => ({
                                        type: "event",
                                        attributes: compact({
                                            properties: entry.properties ?? {},
                                            time: entry.time !== undefined ? toDateTime(entry.time, "events[].time") : undefined,
                                            value: entry.value,
                                            unique_id: entry.unique_id,
                                            metric: { data: { type: "metric", attributes: { name: entry.metric_name } } },
                                        }),
                                    })),
                                },
                            },
                        })),
                    },
                },
            },
        },
    });
    const row = asRecord(payload?.["data"]);
    const out = compact({
        created_job: asString(row?.["id"]) ?? "accepted",
        events: entries.length,
        profiles: groups.size,
        help: [
            "Bulk jobs are asynchronous; poll `klaviyo-axi events list --since <date>` for results",
            "Set \"backfill\": true per entry when importing history so flows do not re-fire",
        ],
    });
    return renderResult(out, json);
}
