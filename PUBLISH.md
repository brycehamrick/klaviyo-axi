# Publish runbook

Everything is prepared and committed; the remaining steps need interactive
auth (browser login, 2FA) or repo creation, so they are manual.

## 1. Create the public GitHub repo

Either click: <https://github.com/new> (name: `klaviyo-axi`, public, no
README/license/gitignore - this repo has them), or install the CLI first:

```sh
brew install gh && gh auth login
gh repo create brycehamrick/klaviyo-axi --public --source . --push
```

The `origin` remote is already wired to
`git@github.com:brycehamrick/klaviyo-axi.git`, so a web-created repo just
needs:

```sh
git push -u origin main
```

## 2. Publish to npm

`klaviyo-axi` was verified unclaimed on the npm registry at build time
(search before publishing in case that changed).

```sh
npm login            # browser + 2FA
npm publish          # access is public via "files" + no "private": true
```

`prepublishOnly` runs the build and the full test suite automatically -
`npm publish` cannot ship a package that fails them.

Verify from a clean directory:

```sh
npx -y klaviyo-axi@latest --version   # expect 0.1.0
KLAVIYO_API_KEY=... npx -y klaviyo-axi@latest account
```

## 3. Verify the skill install

```sh
npx -y skills@latest add brycehamrick/klaviyo-axi --skill klaviyo-axi -g
```

Requires the public repo from step 1 (the skills CLI resolves
`brycehamrick/klaviyo-axi` from GitHub and finds `skills/klaviyo-axi/SKILL.md`).

## 4. Soak, then catalog PR

- Dogfood real workflows for a few days.
- Then follow [docs/upstream-catalog.md](docs/upstream-catalog.md) to add
  klaviyo-axi to the axi.md catalog through no-mistakes. The catalog entry
  is already written there. (Deliberately NOT done yet, per instructions.)

## Release hygiene (every future release)

```sh
npm run typecheck && npm test && npm run build
# bump version in package.json AND src/version.ts, commit as "chore: release v<x.y.z>"
npm publish
git push --tags   # optional: tag v<x.y.z> before pushing
```

## Spec revision upgrades

When Klaviyo ships a new API revision:

```sh
curl -sL https://raw.githubusercontent.com/klaviyo/openapi/main/openapi/stable.json -o /tmp/stable.json
python3 docs/generate-coverage.py /tmp/stable.json   # regenerate the map
# bump DEFAULT_API_REVISION in src/lib/env.ts, adjust commands for breaking
# changes, run the full suite, live-smoke the read paths
```
