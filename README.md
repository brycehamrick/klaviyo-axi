# klaviyo-axi

AXI-compliant CLI for [Klaviyo](https://www.klaviyo.com/) — agent-ergonomic
profiles, lists, segments, campaigns, flows, events, metric analytics,
templates, tags, forms, coupons, catalog, reviews, webhooks, and web feeds
over the Klaviyo JSON:API. Built against the [AXI](https://axi.md/)
principles.

```
$ klaviyo-axi
bin: ~/.local/bin/klaviyo-axi
description: Klaviyo marketing for agents - profiles, lists, segments, ...
auth: klaviyo-api-key
account: Example Org
lists: 10+
segments: 5
campaigns: 12
flows: 8+
help[4]:
  Run `klaviyo-axi profiles list --limit 20` to browse profiles
  ...
```

## Install

```
npm install -g klaviyo-axi
```

Or run on demand: `npx -y klaviyo-axi@latest <command>`.

Agent skill (for Claude Code, Codex, OpenCode, and other skill-aware agents):

```
npx -y skills@latest add brycehamrick/klaviyo-axi --skill klaviyo-axi -g
```

## Authentication

Create a private API key at **Klaviyo > Settings > Configurations > API Keys**
(<https://www.klaviyo.com/settings/account/api-keys>) and export it:

```
export KLAVIYO_API_KEY="..."
```

A `./.env` file in the working directory also works (real environment
variables win). `KLAVIYO_API_URL` optionally overrides the API host (HTTPS
only; default `https://a.klaviyo.com`). `KLAVIYO_API_REVISION` pins the API
revision (default `2026-10-15`). The `client ...` command family uses
`KLAVIYO_PUBLIC_KEY` (your 6-character site id) instead of the private key.
The key is only ever read from the environment — never from flags or prompts —
and is redacted from all error output.

## What it can do

Every operation in Klaviyo's OpenAPI spec (revision 2026-10-15 — **436
operations**) is reachable through this CLI: **294** via dedicated
subcommands, **32** surfaced inline by parent reads, and the long tail via
the `api` raw escape hatch. The complete per-operation map lives in
[docs/endpoint-coverage.md](docs/endpoint-coverage.md).

| Command | Covers |
| --- | --- |
| `account` | Account info: org, industry, timezone, currency |
| `profiles` | List/filter/get/create/update/upsert profiles, merge duplicates, subscribe/unsubscribe, suppress/unsuppress, bulk import + job errors, list/segment/push-token/conversation membership |
| `privacy` | GDPR-style permanent profile deletion (loud gate) |
| `lists` | CRUD, membership add/remove, member browsing, tags, flow triggers |
| `segments` | CRUD, membership, tags, flows, values + series reports |
| `campaigns` | List/get/update/delete/clone, messages + content, scheduling, recipient estimates, send + cancel (loudest gates), values reports |
| `flows` | List/get/update (pause/resume)/delete, actions, messages, tags, values + series reports |
| `events` | List (metric/profile/time/property filters), get, create (custom metrics), bulk create |
| `metrics` | Catalog, properties, custom metrics CRUD, mapped metrics, `report` (metric aggregates — the analytics workhorse) |
| `tags` | CRUD, tag groups, apply/remove across campaigns/flows/lists/segments, what's tagged |
| `templates` | CRUD, clone, render with context, send real test email, universal content, translations, conversions |
| `forms` | CRUD, versions, publish/unpublish (gated), values + series reports |
| `images` | Library list/get/update, upload from URL |
| `coupons` | Coupon CRUD, code CRUD, bulk code jobs |
| `catalog` | Categories/items/variants CRUD + relationships, all 9 bulk job types + job polling |
| `reviews` | List/get, moderation |
| `webhooks` | CRUD + topics |
| `webfeeds` | Live content feeds for emails |
| `brand` | Logos, colors, buttons, social groups, email defaults, brand voice |
| `sms` | Text messaging senders, registrations, configurations |
| `tracking` | Link/collect tracking settings |
| `billing` | Current-period usage and limits |
| `objects` | Klaviyo Data Platform: object types, schemas, records, ingestion logs |
| `data-sources` | Klaviyo Data Platform: sources, record + bulk record jobs |
| `push-tokens` | Mobile push token registry |
| `back-in-stock` | Back-in-stock subscriptions |
| `conversations` | Send conversation messages |
| `client` | Public-key browser endpoints (events, profiles, subscriptions, BIS) |
| `api` | Raw JSON:API escape hatch for anything else |
| `setup` | Ambient session context hooks |

### Examples

```
$ klaviyo-axi profiles list --email ada@example.com
count: 1
profiles[1]{id,email,name,created,updated}:
  01ABC...,ada@example.com,Ada Lovelace,...

$ klaviyo-axi metrics report <metric-id> --measurements count --since 2026-10-22 --interval day
metric_id: ...
interval: day
count: 7
rows[7]{date,count}:
  "2026-10-22T00:00:00+00:00",43
  ...

$ klaviyo-axi campaigns send <id> --confirm      # emails the ENTIRE live audience
```

## AXI principles

1. TOON output by default; `--json` opt-in
2. 3–4 field list rows by default
3. Content truncation with size hints and `--full`
4. Pre-computed aggregates (`N+` more-data markers, cursor hints)
5. Definitive empty states (`0 profiles`, never blank)
6. Structured errors on stdout, exit 2 usage / 1 runtime, unknown flags fail
   loud, never prompts; **every mutation requires `--confirm`**
7. Ambient context via `setup hooks` (opt-in)
8. No-args home view is live content
9. `help[]` next-step suggestions after every output
10. Concise `--help` on every command

## Development

```
npm install
npm run build      # tsc -> dist/ (committed; rebuild on change)
npm test           # vitest, fully mocked HTTP
npm run typecheck
node bin/klaviyo-axi.js <command>
```

See [AGENTS.md](AGENTS.md) for repo conventions (including the live-account
testing rules) and [docs/endpoint-coverage.md](docs/endpoint-coverage.md) for
the full API surface map. Regenerate the coverage doc after a spec revision
with `python3 docs/generate-coverage.py <stable.json>`.

## License

MIT
