# Upstream catalog contribution runbook

How to list klaviyo-axi in the shared AXI catalog on [axi.md](https://axi.md).
Run this only AFTER the npm package is published and dogfooded (soak
period), per the agreed sequence. One-time per listing; the entry stays.
Deliberately NOT done yet.

Source: <https://github.com/kunchenguid/axi/blob/main/CONTRIBUTING.md>

## Preconditions

- [ ] `klaviyo-axi` published on npm and installable via `npx -y klaviyo-axi@latest`
- [ ] Public repo live at <https://github.com/brycehamrick/klaviyo-axi>
- [ ] Skill installs: `npx -y skills@latest add brycehamrick/klaviyo-axi --skill klaviyo-axi -g`
- [ ] `no-mistakes` v1.30.1+ installed locally (`no-mistakes --version`)
- [ ] Node 24 + pnpm available for the axi repo toolchain

## Prepared catalog entry

Append to the `community` list in `catalog.yaml` (alphabetical-ish with
its neighbors; matches the one-to-two-clause style):

```yaml
  - name: klaviyo-axi
    url: https://github.com/brycehamrick/klaviyo-axi
    author: brycehamrick
    domain: Email marketing
    description: "Profiles, lists, segments, campaigns, flows, events, metric analytics, templates, catalog, coupons, tags, and webhooks over the Klaviyo JSON:API - confirm-gated sends and GDPR deletes with token-efficient TOON output."
```

## Steps

1. Fork `kunchenguid/axi` on GitHub, then clone the PARENT repo locally
   and point `origin` back at it (per CONTRIBUTING):

   ```sh
   git clone git@github.com:kunchenguid/axi.git
   cd axi
   git remote set-url origin git@github.com:kunchenguid/axi.git
   git checkout -b add-klaviyo-axi
   ```

2. Append the entry above to the `community` list in `catalog.yaml`.

3. Regenerate the docs tables (Node 24 to match CI):

   ```sh
   pnpm install --frozen-lockfile
   pnpm run docs:gen
   ```

4. Run the same gates CI runs:

   ```sh
   pnpm run format:check
   pnpm run lint
   pnpm --dir packages/axi-sdk-js run build
   pnpm --dir packages/axi-sdk-js test
   ```

5. Commit exactly the three generated files (`catalog.yaml`, `README.md`,
   `docs/index.html`) with a conventional message
   (`docs: add klaviyo-axi to catalog`). Never hand-edit the generated table
   regions.

6. Initialize the gate with YOUR fork as push target, then push THROUGH it:

   ```sh
   no-mistakes init --fork-url git@github.com:brycehamrick/axi.git
   git push no-mistakes
   no-mistakes   # attach to the pipeline, fix findings or auto-fix
   ```

7. When the pipeline passes it pushes to the fork and opens the PR against
   `kunchenguid/axi` automatically, carrying the required signature. The
   `Require no-mistakes` and `Guard generated files` checks must both pass.

## Notes

- Human-authored PRs to `main` MUST go through no-mistakes (v1.30.1+ for
  fork-based contributions); a PR without its signature fails CI and will
  not be reviewed.
- Do NOT edit `packages/axi-sdk-js/CHANGELOG.md` or
  `.release-please-manifest.json` (release-please owns those; CI fails PRs
  that touch them).
- Questions: open an issue or use the AXI Discord (link in CONTRIBUTING).
