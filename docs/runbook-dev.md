# Developer runbook

How to run, test, build and publish Boardmate. There is no server to operate: the product is the extension, which
runs in the user's browser inside Azure DevOps (Services or Server 2022 and newer), plus the static product site.

## Running locally

Requires Node.js 22 or later.

```bash
npm ci
npm run lint && npm run typecheck && npm test   # verify
npm run build                                   # builds the extension into extension/dist
```

- `npm test` runs Vitest for the whole monorepo (`extension`, `shared`, `eval` and the root tests). Filter with
  `npm test -- <path or name>`; there are no per-workspace `test` scripts.
- Root tests worth knowing: `repo-hygiene.test.ts` (English only, no secrets or stray files), `docs-links.test.ts` (no dangling
  design-spec names, and links from the Help page to the site's docs), `release-guard.test.ts` (the publishing jobs in `ci.yml`)
  and `extension/bundle-size.test.mjs` (per-entry size budgets, initial script ≤ 30 KB).
- `SOURCEMAP=1 npm run build` adds source maps (they would otherwise end up in the VSIX).
- The extension build needs no environment variables. To try a build, package it (below) and install it in a test
  organization. Use only synthetic test data.

## Building the VSIX

The extension is packaged with `tfx-cli` from `extension/` after `npm run build`:

```bash
npx --no-install tfx extension create \
  --root extension \
  --manifest-globs vss-extension.json \
  --overrides-file extension/overrides.dev.json \
  --publisher Hardyson \
  --override '{"version":"0.1.999"}' \
  --output-path dist-vsix
```

Dev and prod have **separate extension IDs**: `boardmate-preview` (`extension/overrides.dev.json`, private, name
"Boardmate (dev)") and `boardmate` (`extension/overrides.prod.json`, with the Preview flag). In CI the same command
runs in the `package-vsix` job on a manual run (Actions → CI → Run workflow), which uploads the VSIX as an artifact.

## CI/CD

`.github/workflows/ci.yml` (changes only under `docs/`, `design/`, `site/` or `*.md` don't trigger it):

- **`verify`** — on pull requests and manual runs: `npm ci`, lint, typecheck, test, build.
- **`package-vsix`** — manual runs only: builds a VSIX for the chosen track (dev or prod) and uploads it as an
  artifact. The version is the input, or `0.2.<run number>`.
- **`publish-dev`** — on every push to `main`: publishes the dev VSIX (`Hardyson.boardmate-preview`, version
  `0.2.<run number>`) privately and shares it with the organization in the repo variable `ADO_SHARE_ORG`. It needs a
  publish token (Entra ID through `AZURE_CLIENT_ID`/`AZURE_TENANT_ID`, or the fallback secret `VSCE_PAT`) and
  `ADO_SHARE_ORG`; if either is missing, it skips publishing with a message. Installed extensions update themselves.
- **`publish-prod`** — manual only: Actions → CI → Run workflow with track `prod` and a version. It requires an entry
  for that version in `CHANGELOG.md` (`node extension/changelog.mjs check <version>`), writes the latest releases into
  the packaged `extension/overview.md` ("What's new"), and publishes `Hardyson.boardmate` unshared. Unlike dev, a
  missing token or version fails the run.

Both publishing jobs upload with `--no-wait-validation` and then poll the Marketplace's validation result with
`extension/marketplace-validation.mjs`. The token comes from `.github/actions/marketplace-token`.

`.github/workflows/entra-whoami.yml` — manual: prints the publishing identity's Marketplace id (see below).

### Publishing with Entra ID

Global PATs stop working on **2026-12-01**, so CI signs in to Microsoft Entra ID with workload identity federation:
no secret, no Azure subscription. `.github/actions/marketplace-token` gets a token for the Azure DevOps resource
(`499b84ac-1321-427f-aa17-267ca6975798`) and returns it as a masked step output, which the publish step passes to tfx as `PUBLISH_TOKEN` (`--token`); it is not
placed in the job environment. `marketplace-validation.mjs` sends it as Bearer. Until `AZURE_CLIENT_ID` is set, the action falls back to `VSCE_PAT`.

One-time setup (maintainers only):

1. **Tenant.** Use an Entra tenant you control. A Microsoft account without one can create a free tenant at
   <https://entra.microsoft.com>; no subscription is needed.
2. **App registration.** Go to Entra admin center → App registrations → New registration. Name it
   `boardmate-publisher`, single tenant, no redirect URI. Note the **Application (client) ID** and the
   **Directory (tenant) ID**.
3. **Federated credential.** Open the app → Certificates & secrets → Federated credentials → Add credential:
   - Scenario: "GitHub Actions deploying Azure resources".
   - Organization `<owner>` (owner ID `<owner-id>`), repository `<repo>` (repository ID `<repo-id>`), entity
     **Branch**, branch `main`, audience `api://AzureADTokenExchange`. Find the ids with
     `gh api repos/<owner>/<repo> --jq '.owner.id, .id'`.
   - With GitHub's immutable subject claims the subject becomes
     `repo:<owner>@<owner-id>/<repo>@<repo-id>:ref:refs/heads/main`. It covers both the push to `main` and manual
     runs started on `main`. Add no client secret.
   - The prod job runs in the GitHub environment `production`, which changes its subject to
     `repo:<owner>@<owner-id>/<repo>@<repo-id>:environment:production`. Add a second federated credential with
     entity **Environment**, name `production`. Also create the environment (Settings → Environments → New
     environment → `production`) and set **Required reviewers**, so a prod publish needs an approval. Both are
     repo settings that this repo's files can't do for you.
4. **Repo variables.** In GitHub, go to Settings → Secrets and variables → Actions → **Variables** and add
   `AZURE_CLIENT_ID` and `AZURE_TENANT_ID`. They are identifiers, not secrets.
5. **Marketplace id.** Run Actions → **Entra whoami** → Run workflow. It prints the identity's Marketplace profile as JSON; use its `id`.
6. **Publisher member.** At <https://marketplace.visualstudio.com/manage/publishers/hardyson> → Members → Add, paste
   that **id** (an email address gives TF14045) and choose the role **Contributor**.
7. **Verify.** Watch the next push to `main`. The `publish-dev` log should show "Signed in with Entra ID" and
   "Uploaded dev VSIX … (passed Marketplace validation)".
8. **Retire the PAT.** Delete the repo secret `VSCE_PAT` and revoke the PAT in Azure DevOps (User settings →
   Personal access tokens).

If `azure/login` fails with `AADSTS70021` (no matching federated identity record), the subject does not match. It
is case-sensitive and must be exactly the line in step 3. `gh api repos/<owner>/<repo>/actions/oidc/customization/sub`
shows the prefix GitHub sends.

### When the Marketplace rejects a version

A version that fails Marketplace validation (for example an SVG in the package) blocks every later upload of that extension. The uploads are accepted, but the gallery never registers them, so `publish-dev` stays "pending" and the poller's log only lists the rejected version.

- Removing the extension does not free its ID. The Marketplace answers "The extension already exists." when the same ID is uploaded again.
- This happened to the dev package `boardmate-dev` (rejected 0.1.7). That is why the dev package is now `boardmate-preview`, set in `extension/overrides.dev.json`, which CI reads.

To avoid it:

- Keep SVGs out of the packaged folders. `manifest.test.ts` guards this.
- Watch the "Validation pending… gallery has:" lines in `publish-dev`.

If an ID still gets blocked:

1. Change the ID in `extension/overrides.dev.json`.
2. Install the new extension in the org.

## The eval scripts

Two manual scripts measure the prompts against a real model. They cost the provider's tokens, so they are run by hand,
never in CI. Neither calls Azure DevOps: they use synthetic data only.

- `npm run eval` sends the chat test questions (`eval/questions.json`) to the model, built as in the chat (history
  window and context reminder), reads the **first** tool call per question (the tool is not run) and prints a table
  with the accuracy in percent.
  - `--models gpt-4o-mini,gpt-4.1` runs all questions against each model and compares. Without it, `DEFAULT_MODEL`
    is used.
  - `--real` also reads `eval/real-questions.json` (reviewed questions that users saved with "Save as test question"
    in the chat and exported) and shows them as their own column.
- `npm run eval:templates` runs the template cases (`eval/template-cases.json`) through the same message builder as
  the field panel and roughly checks each answer (`eval/template-checks.ts`).
- Both take `--limit 15` (the first 15) and `--only 1,5,9` (those numbers) for a cheap run. Every line and the run end
  with the tokens used (in, cached, out).

**Settings.** Both scripts read a `.env` file at the repo root if there is one (git-ignored), otherwise the shell's
environment:

| Variable | Purpose | Default |
|---|---|---|
| `AI_PROVIDER` | `openrouter` or `openai-compatible` (the same OpenAI-compatible client) | `openrouter` |
| `AI_BASE_URL` | The service's `…/v1` address. Required for `openai-compatible` | `https://openrouter.ai/api/v1` for `openrouter` |
| `AI_API_KEY` | The service's key (`OPENROUTER_API_KEY` is read as a fallback). Required | – |
| `DEFAULT_MODEL` | The model when `--models` isn't given | `openai/gpt-4o-mini` |
| `AI_TIMEOUT_MS` | Timeout per model call | `60000` |
| `CHAT_HISTORY_MAX_TURNS`, `CHAT_HISTORY_MAX_CHARS` | Optional: the history window for questions with a saved history | the chat's defaults |

**Smoke eval** (once per prompt change, with a cheap model):

```bash
# 17 chat questions: search filters, a single work item, comments, field update/append/title, find_person, move,
# link, sprint summary, create (also "under it"), a plan, "most recently created" and a no-tool question.
npm run eval -- --only 1,6,8,15,21,30,35,37,40,45,49,53,56,57,89,93,97
# 5 template cases: list and formatted output, variables, and three built-in templates.
npm run eval:templates -- --only 1,2,4,10,11
```

Compare the tool hit rate and the tokens with the previous run. Every chat round resends the system prompt and the
tools, and customers pay their provider per token, so watch the token totals when a prompt grows.

**Model requirements:** the chat uses OpenAI-compatible **function/tool calling** in streaming mode (`tools` and
`tool_choice: "auto"` in the request, `tool_calls` deltas in the stream). Any provider a user connects must support
that contract and allow calls from the browser (CORS).

## The product site

`site/` is the product site (<https://boardmate.hardyson.se>), built with Astro. It is a standalone package, not an
npm workspace, and the root CI ignores `site/**`. It renders the user documentation from `site/src/content/docs/` and
the changelog from the root `CHANGELOG.md`.

```bash
cd site
npm install
npm run dev     # http://localhost:4321
npm test        # astro build + routes.test.mjs
```

It is published to GitHub Pages by [`.github/workflows/site.yml`](../.github/workflows/site.yml) on every push to
`main` that touches the site, and its pull requests run the same tests. More in [`site/README.md`](../site/README.md).
