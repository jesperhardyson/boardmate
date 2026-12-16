# Boardmate for Azure DevOps

Your AI teammate in Azure Boards: better work items, smarter breakdowns, and answers from the project's documentation
and code. Boardmate is a free extension for **Azure DevOps Services** and **Azure DevOps Server 2022 and newer**. It
has no server of its own: everything runs in the user's browser, inside Azure DevOps, and AI requests go straight to
the AI service the organization or the user chooses.

- **Publisher:** Hardyson (Jesper Hardyson, sole proprietorship)
- **Product site and documentation:** <https://boardmate.hardyson.se>
- **Marketplace:** "Boardmate for Azure DevOps" (publisher `Hardyson`, extension ID `boardmate`)
- **Feedback and bugs:** [GitHub issues](https://github.com/jesperhardyson/boardmate/issues/new)

## Documentation

- **User guide:** [`docs/user-guide.md`](docs/user-guide.md) — the field panel, the chat, Insights, Break down and
  the settings pages. The user-facing version is on the product site (`site/src/content/docs/`).
- **Roadmap:** [`docs/roadmap.md`](docs/roadmap.md)
- **Developer runbook** (running, testing, building, publishing, eval): [`docs/runbook-dev.md`](docs/runbook-dev.md)
- **Security:** [`docs/security/`](docs/security/) (threat model, data inventory).
- **Instructions for AI assistants:** [`.github/copilot-instructions.md`](.github/copilot-instructions.md)
  (Copilot, Claude etc.) — architecture, security rules, conventions and workflow.

## Repository layout

Monorepo with npm workspaces (`shared`, `extension`) and shared TypeScript types:

```
extension/   The Azure DevOps extension (Preact + Azure DevOps Extension SDK) → VSIX
shared/      Types, DTOs and the browser-safe AI engine (shared/src/ai/engine)
eval/        Manual eval scripts against a real model (npm run eval, never in CI)
site/        The product site (Astro), a standalone package with its own package.json
```

The extension is the whole product. Each contribution (the Boards hub, the work item panel, dialogs, the settings
pages) is its own entry. Azure DevOps is called with the signed-in user's own token, so Azure DevOps enforces the
user's permissions. Settings live in Azure DevOps' Extension Data and chat history in the browser tab's
`sessionStorage`; there is no database.

**Features:**
- Field prompts on the work item form (Description, Acceptance Criteria, Repro Steps and others), with a searchable
  prompt library (default, organization and project templates).
- A chat in the Boards hub and the work item sidebar that reads through a fixed tool allow-list with the user's own
  token. It suggests field changes, new work items, sprints and areas, moves, links and multi-step plans; nothing is
  written until the user approves.
- Sources in the chat: the project wiki and `.md` files in repos, with source chips. Code and pull requests,
  read-only and off by default.
- Insights on the work item form: spec health, decisions and open questions, and rule checks that need no AI.
- Break down work item: child work items or test cases from a type-pair engine, reviewed before they are created.
- Test steps for test cases.
- Organization and project settings: the AI connection, which projects use Boardmate, prompt templates, field
  mapping, sources and Insights.

## How AI is reached

Each organization chooses how its users reach an AI service:

- **Personal key:** each user adds their own key. It is stored in Azure DevOps under that user's account (the User
  scope of Extension Data). Providers: OpenAI, OpenRouter, Azure OpenAI or any OpenAI-compatible https address.
- **Shared key:** an organization administrator saves one key for everyone in **Organization settings › Boardmate › AI
  connection**. Providers: OpenAI, OpenRouter, or your own OpenAI-compatible server at an https address you enter
  (http only to localhost). Everyone who can use Boardmate can read this setting, and any key, with the browser's
  developer tools, so a key should be made only for Boardmate, with a spending limit. Each user
  confirms the shared setting, including the full server address, once, and again whenever it changes, before any
  content is sent. Your own server must allow Boardmate's origin through CORS (the docs say which).

A personal key wins over a shared key. Work item content and chat text go from the browser straight to the chosen
provider, under the customer's own agreement with that provider. Hardyson receives no content, usage data or
telemetry. Anthropic is not offered until it has been verified live from the browser; a gateway mode (a server the
organization runs itself) is designed but not built.

## Development

Requires Node.js 22 or later.

```bash
npm ci
npm run lint        # ESLint
npm run typecheck   # tsc --noEmit
npm test            # Vitest, the whole monorepo (filter with npm test -- <path or name>)
npm run build       # builds the extension into extension/dist
```

Run all four before a pull request; CI runs the same. There are no per-workspace `test` scripts. See
[CONTRIBUTING.md](CONTRIBUTING.md) for the workflow and conventions.

- **Branch workflow:** `feature/NAME` or `fix/NAME`, into `main` via pull request.
- **Packaging, publishing and the eval scripts:** see [`docs/runbook-dev.md`](docs/runbook-dev.md).
- **The site:** `cd site && npm install && npm run dev`; see [`site/README.md`](site/README.md).

## Trying a build in your own organization

An Azure DevOps extension can only run inside Azure DevOps, so to try a build you publish it privately under your
own Marketplace publisher and share it with a test organization:

1. Create a publisher at <https://marketplace.visualstudio.com/manage> (free).
2. Build and package with your publisher ID:

   ```bash
   npm ci && npm run build
   npx tfx-cli extension create --root extension --manifest-globs vss-extension.json \
     --overrides-file extension/overrides.dev.json --publisher <your-publisher> \
     --override '{"version":"0.1.1"}' --output-path dist-vsix
   ```

3. Upload the VSIX on the publisher page, share it with your test organization, and install it there.
4. Open **Organization settings › Boardmate › AI connection**, or add your own key the first time you use an AI
   feature. Use synthetic test data.

## Platform

- **Target:** Azure DevOps Services and Azure DevOps Server 2022 and newer. All REST calls use `api-version=7.0`
  (`ADO_API_VERSION` in `shared/src/ado-api.ts`).
- **Language:** English only — UI, prompts and documentation. The assistant answers in the language the user writes
  in (English by default).
- **Dev and prod** have separate extension IDs (`boardmate-preview` / `boardmate`, see
  `extension/overrides.dev.json` and `overrides.prod.json`).

## Security (selection)

- **The LLM is never the security boundary.** Authorization is enforced in code: every tool call runs with the user's
  own Azure DevOps token, and the agent can only call a fixed tool allow-list.
- **The Azure DevOps token only goes to Azure DevOps hosts**, never to an AI provider, and every call with a
  credential refuses redirects.
- **Sanity limits:** quantity caps per operation, and destructive operations (delete project, mass delete) are
  excluded from the agent's capabilities.
- **Preview and confirmation** for all changes; AI-generated content is clearly labeled.

The full rules are in [`.github/copilot-instructions.md`](.github/copilot-instructions.md).

## Brand

The logo is **"Card Stack B"**: two stacked work-item cards form a B, and the holes in the cards double
as text lines. Colours: teal `#0f5e5a`, mint `#bfe8dc`, cream `#f7f4ec`; in dark theme the tile is
mint and the cards teal.

- **SVGs** in `design/logo/` are the sources (the Marketplace rejects SVG in a VSIX): `boardmate-mark.svg` (master, 256 grid), `boardmate-mark-24.svg` and
  `boardmate-mark-16.svg` (pixel-fitted for small sizes), `boardmate-avatar.svg` (the assistant, with a smile),
  each with a `-dark` variant.
- **PNGs** for the manifest: `extension-icon.png` (Marketplace, 128 px, from the master) and
  `menu-icon-{light,dark}.png` (16 px, with `@2x` from the 16 px drawing at exactly ×2).
- **In the UI** the mark and the avatar are inline SVG data URIs (`extension/src/ui/brand.ts`) in the
  ADO theme's light or dark variant; `brand.test.ts` checks that they match the SVG files.
- **Wordmark:** "Boardmate" in Manrope 700, teal (cream in dark theme), with "for Azure DevOps" in
  Manrope 500.

## License

[Apache License 2.0](LICENSE). The names "Boardmate" and "Hardyson" and the logos are not licensed for use as
trademarks; see [NOTICE](NOTICE). Security issues: see [SECURITY.md](SECURITY.md).
