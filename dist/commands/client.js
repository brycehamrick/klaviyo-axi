import { AxiError } from "axi-sdk-js";
import { renderResult } from "../lib/output.js";
import { parseFlags, parseJsonObjectFlag, requireConfirm, requireString, } from "../lib/args.js";
import { compact } from "../lib/coerce.js";
import { requirePublicKey } from "../lib/auth.js";
export const CLIENT_HELP = `klaviyo-axi client - public-key browser endpoints (/client/*)

These mirror Klaviyo's browser JavaScript APIs and are scoped to the public
site id (KLAVIYO_PUBLIC_KEY, sent as ?company_id=...). No private key is
required. Every subcommand here writes real data for real people and needs
--confirm.

subcommands (all writes, require --confirm):
  client event --metric <name> --email <e> [--properties <json>]
                                     track an event for a profile
  client profile --email <e> [--first-name <n>] [--last-name <n>]
                                     upsert a profile identified by email
  client subscribe --list-id <id> --email <e> [--custom-source <s>]
                                     subscribe a profile to a list (records
                                     email consent; this is a real signup)
  client back-in-stock --email <e> --variant-id <id>
                                     back-in-stock alert (EMAIL channel)

examples:
  klaviyo-axi client event --metric "Viewed Product" --email a@example.com \\
    --properties '{"Brand":"Acme"}' --confirm
  klaviyo-axi client subscribe --list-id Y6nRLr --email a@example.com \\
    --custom-source "Footer form" --confirm`;
const EVENT_FLAGS = {
    metric: { type: "string" },
    email: { type: "string" },
    properties: { type: "string" },
    confirm: { type: "boolean" },
    json: { type: "boolean" },
};
const PROFILE_FLAGS = {
    email: { type: "string" },
    "first-name": { type: "string" },
    "last-name": { type: "string" },
    confirm: { type: "boolean" },
    json: { type: "boolean" },
};
const SUBSCRIBE_FLAGS = {
    "list-id": { type: "string" },
    email: { type: "string" },
    "custom-source": { type: "string" },
    confirm: { type: "boolean" },
    json: { type: "boolean" },
};
const BIS_FLAGS = {
    email: { type: "string" },
    "variant-id": { type: "string" },
    confirm: { type: "boolean" },
    json: { type: "boolean" },
};
const VERBS = "event, profile, subscribe, back-in-stock";
export async function clientCommand(args, ctx) {
    const sub = args[0];
    const rest = args.slice(1);
    switch (sub) {
        case "event":
            return clientEvent(rest, ctx);
        case "profile":
            return clientProfile(rest, ctx);
        case "subscribe":
            return clientSubscribe(rest, ctx);
        case "back-in-stock":
            return clientBackInStock(rest, ctx);
        case undefined:
        case "--help":
        case "help":
            return { help_text: CLIENT_HELP };
        default:
            throw new AxiError(`unknown client subcommand: ${sub} (valid: ${VERBS})`, "VALIDATION_ERROR", [
                "Run `klaviyo-axi client --help` to see subcommands",
            ]);
    }
}
async function clientEvent(args, ctx) {
    const commandPath = "klaviyo-axi client event";
    const { values } = parseFlags(args, commandPath, EVENT_FLAGS);
    const metric = requireString(values, "metric", commandPath);
    const email = requireString(values, "email", commandPath);
    const properties = parseJsonObjectFlag(values, "properties") ?? {};
    if (metric === undefined || email === undefined) {
        throw new AxiError("client event requires --metric <name> and --email <e>", "VALIDATION_ERROR", [
            `Run \`${commandPath} --help\` for usage`,
        ]);
    }
    const json = values["json"] === true;
    requirePublicKey(ctx, commandPath);
    requireConfirm(values, commandPath, `track a real "${metric}" event for ${email} (may trigger live flows)`);
    // Per the 2026-10-15 spec, the client event body nests metric + profile
    // inside attributes (EventCreateQueryV2), not relationships.
    const payload = await ctx.client.request("POST", "/client/events", {
        query: { company_id: ctx.config.publicKey },
        body: {
            data: {
                type: "event",
                attributes: {
                    properties,
                    metric: { data: { type: "metric", attributes: { name: metric } } },
                    profile: { data: { type: "profile", attributes: { email } } },
                },
            },
        },
    });
    const out = compact({
        submitted: `event "${metric}" for ${email}`,
        help: ["Events show up under `klaviyo-axi events` (private key) once processed"],
    });
    return renderResult(out, json);
}
async function clientProfile(args, ctx) {
    const commandPath = "klaviyo-axi client profile";
    const { values } = parseFlags(args, commandPath, PROFILE_FLAGS);
    const email = requireString(values, "email", commandPath);
    const firstName = requireString(values, "first-name", commandPath);
    const lastName = requireString(values, "last-name", commandPath);
    if (email === undefined) {
        throw new AxiError("client profile requires --email <e>", "VALIDATION_ERROR", [
            `Run \`${commandPath} --help\` for usage`,
        ]);
    }
    const json = values["json"] === true;
    requirePublicKey(ctx, commandPath);
    requireConfirm(values, commandPath, `upsert a real profile for ${email}`);
    const payload = await ctx.client.request("POST", "/client/profiles", {
        query: { company_id: ctx.config.publicKey },
        body: {
            data: {
                type: "profile",
                attributes: compact({ email, first_name: firstName, last_name: lastName }),
            },
        },
    });
    const out = compact({
        submitted: `profile upsert for ${email}`,
        help: ["Find the profile afterwards with `klaviyo-axi profiles list --email` (private key)"],
    });
    return renderResult(out, json);
}
async function clientSubscribe(args, ctx) {
    const commandPath = "klaviyo-axi client subscribe";
    const { values } = parseFlags(args, commandPath, SUBSCRIBE_FLAGS);
    const listId = requireString(values, "list-id", commandPath);
    const email = requireString(values, "email", commandPath);
    const customSource = requireString(values, "custom-source", commandPath);
    if (listId === undefined || email === undefined) {
        throw new AxiError("client subscribe requires --list-id <id> and --email <e>", "VALIDATION_ERROR", [
            `Run \`${commandPath} --help\` for usage`,
        ]);
    }
    const json = values["json"] === true;
    requirePublicKey(ctx, commandPath);
    requireConfirm(values, commandPath, `subscribe a real person (${email}) to list ${listId} — this records email consent and opts them into live sends`);
    const payload = await ctx.client.request("POST", "/client/subscriptions", {
        query: { company_id: ctx.config.publicKey },
        body: {
            data: {
                type: "subscription",
                attributes: compact({
                    custom_source: customSource,
                    profile: { data: { type: "profile", attributes: { email } } },
                }),
                relationships: {
                    list: { data: { type: "list", id: listId } },
                },
            },
        },
    });
    const out = compact({
        submitted: `subscription request for ${email} to list ${listId}`,
        help: ["Verify membership with `klaviyo-axi lists profiles <list-id>` (private key)"],
    });
    return renderResult(out, json);
}
async function clientBackInStock(args, ctx) {
    const commandPath = "klaviyo-axi client back-in-stock";
    const { values } = parseFlags(args, commandPath, BIS_FLAGS);
    const email = requireString(values, "email", commandPath);
    const variantId = requireString(values, "variant-id", commandPath);
    if (email === undefined || variantId === undefined) {
        throw new AxiError("client back-in-stock requires --email <e> and --variant-id <id>", "VALIDATION_ERROR", [
            "Variant ids look like $shopify:::$default:::33001893429341",
            `Run \`${commandPath} --help\` for usage`,
        ]);
    }
    const json = values["json"] === true;
    requirePublicKey(ctx, commandPath);
    requireConfirm(values, commandPath, `create a real back-in-stock alert for ${email} on variant ${variantId}`);
    const payload = await ctx.client.request("POST", "/client/back-in-stock-subscriptions", {
        query: { company_id: ctx.config.publicKey },
        body: {
            data: {
                type: "back-in-stock-subscription",
                attributes: {
                    channels: ["EMAIL"],
                    profile: { data: { type: "profile", attributes: { email } } },
                },
                relationships: {
                    variant: { data: { type: "catalog-variant", id: variantId } },
                },
            },
        },
    });
    const out = compact({
        submitted: `back-in-stock alert for ${email} on ${variantId}`,
        help: ["Alerts fire via your back-in-stock flow when the variant restocks"],
    });
    return renderResult(out, json);
}
