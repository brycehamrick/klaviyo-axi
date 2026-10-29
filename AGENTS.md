# AGENTS.md

Guidance for AI agents working in this repository.

## What this is

`klaviyo-axi` is an AXI-compliant CLI over the Klaviyo JSON:API
(`https://a.klaviyo.com/api`). It is intended for the
[AXI catalog](https://axi.md/). Keep the AXI principles in mind for every
change:

1. TOON output by default, `--json` opt-in
2. 3-4 field list schemas by default
3. Truncate with size hints, `--full` escape hatch
4. Pre-computed aggregates (counts, `N+` more-data markers, cursor hints)
5. Definitive empty states ("0 results")
6. Structured errors on stdout; exit 2 usage / 1 runtime; unknown flags fail
   loud; never prompt
7. Ambient context via `setup hooks`, opt-in only
8. No-args home view is live content, not help
9. `help[]` next-step suggestions after output
10. Every command has a concise `--help`

## Hard rules

- **Never commit secrets or live account data.** `KLAVIYO_API_KEY` stays in
  the environment or `.env` (gitignored). Tests must pass with no credentials
  set. Never echo the key, real profile emails, real account names/ids, list
  ids, or access tokens into files, tests, docs, or commit messages. Use
  `@example.com` addresses, `<id>` placeholders, and generic names in
  examples and fixtures.
- **No real account data in tests or fixtures.** All HTTP is mocked via
  `test/helpers.ts` (`contextFor`). Command code never calls `fetch`.
- **Commit `dist/` with every source change.** The build output ships in the
  repo so clone-and-run and GitHub installs need no build step; after editing
  `src/`, run `npm run build` and commit `dist/` in the same change.
- **Network access lives in `src/api/client.ts` only.** Commands receive an
  injected client; tests pass a fake.
- **Mutations require `--confirm`, verified before any network call** —
  including lookups a mutation might need (e.g. email -> profile id
  resolution). A test must exist proving no client call happens without it.
- **Live-impact operations get loud gates**: campaign `send`, GDPR
  `privacy delete`, form `publish`, and sequence-style publishes must say what
  they do to real humans in the gate error.
- **Exit codes:** `VALIDATION_ERROR` (and only it) maps to exit 2; everything
  else is 1. The SDK's `exitCodeForError` owns this.
- **Token scrubbing:** every error path passes through `redact()` (client
  already does this).
- **Live-environment testing:** this repo's `.env` points at a real Klaviyo
  production account. Smoke-test reads freely; for writes use only throwaway
  resources (`klaviyo-axi-smoke*` names, `@example.com` profiles) and delete
  them afterwards. Never email, suppress, unsubscribe, merge, or delete real
  profiles; never touch existing lists, campaigns, flows, templates, or
  webhooks.

## Klaviyo API notes

- JSON:API at `https://a.klaviyo.com`: responses are `{data, links, included}`;
  list payloads page with `page[cursor]` (max 100) and carry `links.next`;
  mutations return the resource; deletes return 204; async jobs (sends, bulk
  imports, report queries) return 202 + a job resource to poll.
- Auth: `Authorization: Klaviyo-API-Key <key>` + pinned `revision` header
  (default `2026-10-15`, override via `KLAVIYO_API_REVISION`).
- Filters: Klaviyo's function syntax (`equals(email,"a@b.com")`,
  `any(id,["x"])`, `greater-than(created,"2026-01-01T00:00:00Z")`), ANDed with
  commas. Build convenience flags via `src/lib/jsonapi.ts` helpers; raw
  `--filter` always passes through (ANDed).
- Datetimes are RFC 3339; accept `YYYY-MM-DD` and expand to midnight UTC via
  `toDateTime()`.
- `/client/*` endpoints use the public site id (`KLAVIYO_PUBLIC_KEY`), never
  the private key.
- Report queries (campaign/flow/segment/form values+series, metric
  aggregates) are POST bodies with statistics/interval/dimension; they are
  read-only but POST — no `--confirm` needed.

## Layout

```
bin/klaviyo-axi.js   entrypoint; fast-path version probe, then dist/
src/lib/             args (strict parseArgs), env (config + redaction +
                     .env fallback), output (--json + empty states),
                     jsonapi (cursor pagination, filter builders, list
                     envelopes), truncate, coerce, auth
src/api/client.ts    REST client: fetch, revision header, JSON:API errors
src/commands/        one file per command family
src/index.ts         runAxiCli registration
test/                vitest, fully mocked HTTP (helpers.ts fake client)
skills/klaviyo-axi/  installable agent skill (SKILL.md)
docs/                endpoint coverage map + catalog contribution runbook
```

## Commands

```
npm run build       # tsc -> dist/ (committed to the repo; rebuild on change)
npm test            # vitest run
npm run typecheck
```

Run the CLI locally with `node bin/klaviyo-axi.js` (after `npm run build`).

## Conventions

- New command family: add `src/commands/<family>.ts` exporting
  `<FAMILY>_HELP` and `<family>Command(args, ctx)`, register in
  `src/index.ts` (commands + COMMAND_HELP), extend
  `skills/klaviyo-axi/SKILL.md` + README when the surface changes.
- Subcommand dispatch mirrors `lists.ts`: `switch (sub)` with
  `undefined/--help/help` returning `{ help_text: ... }` and unknown
  subcommands throwing VALIDATION_ERROR with the valid set.
- List reads: `resolvePagination` + `paginationQuery` + `resourceRows` +
  `listEnvelope`; add convenience filter flags per the endpoint's documented
  filter fields; `--filter`/`--sort`/`--fields`/`--include` passthrough where
  the endpoint supports them.
- Single reads: parse via `asRecord`/`attributesOf`/`compact`; always add
  `help[]` next steps.
- Writes: validate all flags, `requireApiKey`, then `requireConfirm`, then
  exactly one request.
- Long text (HTML bodies, template markup, descriptions): `snippet()` in
  list rows, `truncateText()` in singletons, `--full` flag to disable.
- URL-encode path ids: `encodeURIComponent(id)`.
- Address profiles by id only (Klaviyo has no email-keyed GET); provide
  `--email` convenience on `profiles list`/lookup helpers that resolve email
  -> id with one `equals(email,...)` list call BEFORE the confirm gate.
