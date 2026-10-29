import { runAxiCli } from "axi-sdk-js";
import type { AxiRenderable } from "./lib/output.js";
import { VERSION } from "./version.js";
import { getCommandContext, type CommandContext } from "./context.js";
import { homeCommand } from "./commands/home.js";
import { accountCommand, ACCOUNT_HELP } from "./commands/account.js";
import { profilesCommand, PROFILES_HELP } from "./commands/profiles.js";
import { listsCommand, LISTS_HELP } from "./commands/lists.js";
import { segmentsCommand, SEGMENTS_HELP } from "./commands/segments.js";
import { campaignsCommand, CAMPAIGNS_HELP } from "./commands/campaigns.js";
import { flowsCommand, FLOWS_HELP } from "./commands/flows.js";
import { eventsCommand, EVENTS_HELP } from "./commands/events.js";
import { metricsCommand, METRICS_HELP } from "./commands/metrics.js";
import { tagsCommand, TAGS_HELP } from "./commands/tags.js";
import { templatesCommand, TEMPLATES_HELP } from "./commands/templates.js";
import { formsCommand, FORMS_HELP } from "./commands/forms.js";
import { imagesCommand, IMAGES_HELP } from "./commands/images.js";
import { couponsCommand, COUPONS_HELP } from "./commands/coupons.js";
import { catalogCommand, CATALOG_HELP } from "./commands/catalog.js";
import { reviewsCommand, REVIEWS_HELP } from "./commands/reviews.js";
import { webhooksCommand, WEBHOOKS_HELP } from "./commands/webhooks.js";
import { webfeedsCommand, WEBFEEDS_HELP } from "./commands/webfeeds.js";
import { brandCommand, BRAND_HELP } from "./commands/brand.js";
import { smsCommand, SMS_HELP } from "./commands/sms.js";
import { trackingCommand, TRACKING_HELP } from "./commands/tracking.js";
import { billingCommand, BILLING_HELP } from "./commands/billing.js";
import { privacyCommand, PRIVACY_HELP } from "./commands/privacy.js";
import { objectsCommand, OBJECTS_HELP } from "./commands/objects.js";
import { dataSourcesCommand, DATA_SOURCES_HELP } from "./commands/data-sources.js";
import { clientCommand, CLIENT_HELP } from "./commands/client.js";
import { pushTokensCommand, PUSH_TOKENS_HELP } from "./commands/push-tokens.js";
import { backInStockCommand, BACK_IN_STOCK_HELP } from "./commands/back-in-stock.js";
import { conversationsCommand, CONVERSATIONS_HELP } from "./commands/conversations.js";
import { apiCommand, API_HELP } from "./commands/api.js";
import { setupCommand, SETUP_HELP } from "./commands/setup.js";

export const DESCRIPTION =
  "Klaviyo marketing for agents - profiles, lists, segments, campaigns, flows, events, metrics, templates, catalog, coupons, tags, and webhooks over the Klaviyo JSON:API";

const TOP_LEVEL_HELP = `klaviyo-axi - ${DESCRIPTION}

commands:
  account                 authenticated account: org, industry, timezone
  profiles ...            people: list, get, create, upsert, suppress,
                          subscribe, merge, bulk import, GDPR delete
  lists ...               audience lists: members, add/remove, tags, triggers
  segments ...            behavior segments + membership + reports
  campaigns ...           email/SMS campaigns: clone, schedule, send
                          (send needs --confirm), stats
  flows ...               automations: actions, messages, reports
  events ...              activity events: list, create, bulk create
  metrics ...             metric catalog + analytics (report)
  tags ...                tags and tag groups across campaigns/flows/lists
  templates ...           email templates: clone, render, translations
  forms ...               signup forms: versions, publish, reports
  images ...              image library: upload from URL, list, update
  coupons ...             coupon definitions and codes
  catalog ...             ecommerce catalog: categories, items, variants
  reviews ...             product reviews and moderation
  webhooks ...            event webhooks + topics
  webfeeds ...            live content feeds for emails
  brand ...               brand assets: logos, colors, buttons, voice
  sms ...                 text messaging senders and registrations
  tracking ...            link/collect tracking settings
  billing ...             billing usage summaries
  privacy ...             GDPR profile deletion (permanent)
  objects ...             Klaviyo Data Platform: types, schemas, records
  data-sources ...        Klaviyo Data Platform: sources and records
  push-tokens ...         mobile push tokens
  back-in-stock ...       back-in-stock subscriptions
  conversations ...       send conversation messages
  client ...              public-key /client endpoints (browser APIs)
  api ...                 raw JSON:API escape hatch (/api/*)
  setup hooks|status      install ambient session context

global flags: --help, -v/--version, update (self-update)

auth: KLAVIYO_API_KEY env var (private key from Klaviyo > Settings > API Keys).
KLAVIYO_API_URL overrides the base https://a.klaviyo.com (HTTPS only).
KLAVIYO_API_REVISION pins the API revision (default 2026-10-15).
client ... commands use KLAVIYO_PUBLIC_KEY (6-char site id) instead.

all writes require --confirm.

run \`klaviyo-axi <command> --help\` for a command reference.`;

interface HelpEntry {
  help: string;
}

const COMMAND_HELP: Record<string, HelpEntry> = {
  account: { help: ACCOUNT_HELP },
  profiles: { help: PROFILES_HELP },
  lists: { help: LISTS_HELP },
  segments: { help: SEGMENTS_HELP },
  campaigns: { help: CAMPAIGNS_HELP },
  flows: { help: FLOWS_HELP },
  events: { help: EVENTS_HELP },
  metrics: { help: METRICS_HELP },
  tags: { help: TAGS_HELP },
  templates: { help: TEMPLATES_HELP },
  forms: { help: FORMS_HELP },
  images: { help: IMAGES_HELP },
  coupons: { help: COUPONS_HELP },
  catalog: { help: CATALOG_HELP },
  reviews: { help: REVIEWS_HELP },
  webhooks: { help: WEBHOOKS_HELP },
  webfeeds: { help: WEBFEEDS_HELP },
  brand: { help: BRAND_HELP },
  sms: { help: SMS_HELP },
  tracking: { help: TRACKING_HELP },
  billing: { help: BILLING_HELP },
  privacy: { help: PRIVACY_HELP },
  objects: { help: OBJECTS_HELP },
  "data-sources": { help: DATA_SOURCES_HELP },
  client: { help: CLIENT_HELP },
  "push-tokens": { help: PUSH_TOKENS_HELP },
  "back-in-stock": { help: BACK_IN_STOCK_HELP },
  conversations: { help: CONVERSATIONS_HELP },
  api: { help: API_HELP },
  setup: { help: SETUP_HELP },
};

type Command = (args: string[], ctx: CommandContext) => Promise<AxiRenderable>;

function withContext(command: Command): (args: string[]) => Promise<AxiRenderable> {
  return (args: string[]) => command(args, getCommandContext());
}

export async function main(): Promise<void> {
  await runAxiCli({
    description: DESCRIPTION,
    version: VERSION,
    topLevelHelp: TOP_LEVEL_HELP,
    getCommandHelp: (command: string) => COMMAND_HELP[command]?.help ?? null,
    home: withContext(homeCommand),
    commands: {
      account: withContext(accountCommand),
      profiles: withContext(profilesCommand),
      lists: withContext(listsCommand),
      segments: withContext(segmentsCommand),
      campaigns: withContext(campaignsCommand),
      flows: withContext(flowsCommand),
      events: withContext(eventsCommand),
      metrics: withContext(metricsCommand),
      tags: withContext(tagsCommand),
      templates: withContext(templatesCommand),
      forms: withContext(formsCommand),
      images: withContext(imagesCommand),
      coupons: withContext(couponsCommand),
      catalog: withContext(catalogCommand),
      reviews: withContext(reviewsCommand),
      webhooks: withContext(webhooksCommand),
      webfeeds: withContext(webfeedsCommand),
      brand: withContext(brandCommand),
      sms: withContext(smsCommand),
      tracking: withContext(trackingCommand),
      billing: withContext(billingCommand),
      privacy: withContext(privacyCommand),
      objects: withContext(objectsCommand),
      "data-sources": withContext(dataSourcesCommand),
      client: withContext(clientCommand),
      "push-tokens": withContext(pushTokensCommand),
      "back-in-stock": withContext(backInStockCommand),
      conversations: withContext(conversationsCommand),
      api: withContext(apiCommand),
      setup: (args: string[]) => setupCommand(args),
    },
  });
}

// Direct execution (node dist/index.js) instead of the bin wrapper.
if (process.argv[1]?.endsWith("index.js")) {
  await main();
}
