import { asRecord, asRecordArray, asString } from "../lib/coerce.js";
/**
 * AXI principles 7, 8, 9: the no-argument home view is live content, not
 * help. Unauthenticated runs make zero network calls; authenticated runs make
 * a handful of cheap page-size-1 calls (account, lists, campaigns, flows) and
 * degrade gracefully when any of them fails. Klaviyo list responses carry no
 * totals, so counts come back as `N` (exact, last page) or `N+` (more exist).
 */
const COMMAND_LIST = "account profiles lists segments campaigns flows events metrics tags templates forms images coupons catalog reviews webhooks webfeeds brand sms tracking billing privacy objects data-sources push-tokens back-in-stock conversations client api setup";
export async function homeCommand(_args, ctx) {
    const authed = ctx.config.apiKey !== undefined;
    const out = {
        auth: authed ? "klaviyo-api-key" : "none",
    };
    if (!authed) {
        out["setup"] = "export KLAVIYO_API_KEY=... (Klaviyo > Settings > API Keys)";
        out["commands"] = COMMAND_LIST;
        out["help"] = [
            "Run `klaviyo-axi --help` for the command list",
            "Export KLAVIYO_API_KEY to unlock live data",
            "Run `klaviyo-axi setup hooks` for ambient context in every session",
        ];
        return out;
    }
    try {
        const account = await ctx.client.request("GET", "/api/accounts", { timeoutMs: 10_000 });
        const row = asRecordArray(account?.["data"])[0];
        const attrs = asRecord(row?.["attributes"]);
        const contact = asRecord(attrs?.["contact_information"]);
        if (row) {
            out["account"] =
                asString(contact?.["organization_name"]) ?? asString(contact?.["default_sender_email"]) ?? (asString(row["id"]) ?? "unknown");
        }
    }
    catch {
        out["account"] = "unavailable (run `klaviyo-axi account` to see the error)";
    }
    for (const [key, path] of [
        ["lists", "/api/lists"],
        ["segments", "/api/segments"],
        ["campaigns", "/api/campaigns"],
        ["flows", "/api/flows"],
    ]) {
        try {
            const payload = await ctx.client.request("GET", path, {
                query: { "page[size]": 1 },
                timeoutMs: 10_000,
            });
            const rows = asRecordArray(payload?.["data"]);
            const links = asRecord(payload?.["links"]);
            const more = asString(links?.["next"]) !== undefined;
            out[key] = rows.length === 0 ? 0 : more ? "1+" : rows.length;
        }
        catch {
            out[key] = "unknown (run `klaviyo-axi " + key + " list`)";
        }
    }
    out["commands"] = COMMAND_LIST;
    out["help"] = [
        "Run `klaviyo-axi profiles list --limit 20` to browse profiles",
        "Run `klaviyo-axi campaigns list` to review marketing campaigns",
        "Run `klaviyo-axi metrics report` to query metric analytics",
        "Run `klaviyo-axi <command> --help` for any command reference",
    ];
    return out;
}
