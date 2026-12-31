# Publishing checklist — plugin-julie-security

Prepared 2026-12-31. **Nothing has been published yet.** Publishing needs npm + GitHub
authentication, so it stops here for Demetrius's exact approval and sign-in taps.
Cost: **free** (npm publish, GitHub repo, and registry PR are all free).

## Requirements (docs.elizaos.ai/guides/publish-a-plugin, checked 2026-12-31)

- [x] Package `name` starts with `plugin-` → `plugin-julie-security`
- [x] Custom `description` in package.json (not a placeholder)
- [x] `images/logo.jpg` 400×400, under 500KB (16KB)
- [x] `images/banner.jpg` 1280×640, under 1MB (74KB)
- [x] `agentConfig` section (`pluginType: elizaos:plugin:1.0.0` + parameters)
- [x] README with install/config/examples and affiliation disclosure
- [x] `dist/` built (JS bundle + hand-written `index.d.ts`; the full build below regenerates declarations from source)
- [x] Tests pass with mocked fetch (`npm test`, 12/12)
- [ ] npm name availability: no existing `plugin-julie-security` found in public
      search on 2026-12-31, but that is not proof. Confirm at publish time
      (`npm view plugin-julie-security` — a 404 means the name is free).
- [ ] GitHub repo `demetriusrjames-png/plugin-julie-security` does not exist yet;
      the publish flow creates it. Until then the `repository`/`bugs` links in
      package.json point at the planned repo — create it with that exact name,
      or update those fields before publishing.
- [ ] Add the `elizaos-plugins` topic to the GitHub repo (discovery).

## Exact publish steps (Demetrius taps / approves each sign-in)

1. **Full build with type declarations** (needs one dependency install):
   ```bash
   cd ~/workspace/julie-elizaos-plugin
   npm install
   npm run build        # Bun bundle + tsc declarations into dist/
   npm run typecheck
   npm test
   npm pack --dry-run   # eyeball the file list: dist, images, README, LICENSE only
   ```
2. **Check the npm name is free** (public, no sign-in):
   ```bash
   npm view plugin-julie-security   # expect a 404 "not found"
   ```
3. **Sign in** (Demetrius enters credentials/codes himself — never in chat):
   - npm: `npm login` (account `julie-security`; security-key 2FA may need his key)
   - GitHub: `gh auth login`, or let the publish command prompt for a token.
     If it asks for a classic personal access token named "elizaOS Publishing",
     the docs list scopes `repo`, `read:org`, `workflow`. That is a broad token —
     approve it knowingly, and delete it after publishing if it is not needed again.
4. **Dry run first:**
   ```bash
   elizaos publish --test
   ```
   Fix anything it flags (name, description, images) before continuing.
   Note: the elizaOS CLI requires Bun (`bun install -g @elizaos/cli` if missing).
5. **Publish** (only on Demetrius's explicit go-ahead):
   ```bash
   elizaos publish
   ```
   This publishes to npm, creates/updates the GitHub repo, and opens the
   registry pull request (docs point at `elizaos-plugins/registry`).
   Manual fallback if the CLI misbehaves: `npm publish`, push the repo to
   GitHub with the `elizaos-plugins` topic, then open the registry PR by hand
   using `registry-entry.json` in this folder.
6. **Registry review:** an elizaOS core team member reviews the PR (requirements,
   no malicious code, working plugin, images, description). Typical review time
   **1–3 business days**. If changes are requested, address them and re-submit.
   After approval the plugin is discoverable via `elizaos plugins list`, and the
   registry auto-syncs future npm updates (no manual registry edit per release).
7. **Verify live, don't assume:** open the npm package page and the registry
   listing, check name/version/description/images, and install it into a scratch
   elizaOS project once (`elizaos plugins add plugin-julie-security`) before
   announcing it anywhere.

## Future updates

After the first publish, use standard workflows, not `elizaos publish`:
bump the version, `npm run build`, `npm publish`, `git push` (+ tags).
The registry syncs from npm automatically.

## Safety notes

- No secrets in this package: no API key required, no wallet private key
  accepted anywhere, no autopay. The only optional secret is
  `JULIE_SESSION_KEY` (a paid-pass session key), read from runtime settings/env.
- Do not publish from an account/session that would pop repeated approval
  prompts; one deliberate sign-in by Demetrius is the whole auth step.

## Prep verified 2026-12-31 ~06:10 EST (nothing published/signed in)
- npm install OK (119 pkgs); build/typecheck/test 12/12; pack dry-run 10 files, 88.8 kB.
- Fixed during prep: RuntimeLike.getSetting type (tsc declarations failed before),
  added "packageType": "plugin" (CLI 1.7.2 publish rejects without it).
- npm name plugin-julie-security: 404/free. @elizaos/cli 1.7.2 installed via bun
  (~/.bun/bin/elizaos; PATH may need that dir). One postinstall blocked by bun.
- gh auth: not logged in. npm whoami: ENEEDAUTH (not logged in).
- `elizaos publish --test` needs auth FIRST (npm whoami + GitHub credentials);
  not purely local, so not run. Publish prompts: GitHub username + classic PAT
  (repo, read:org, workflow — not fine-grained), stored by CLI; npm login if
  whoami fails. Default publish = npm + GitHub repo + registry PR.
