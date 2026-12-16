# Threat model

What Boardmate protects, where the trust boundaries are, the threats that matter and the controls against them. The
numbers refer to the security rules in [`.github/copilot-instructions.md`](../../.github/copilot-instructions.md). What
is stored where is in [`data-inventory.md`](data-inventory.md).

Last reviewed: 2026-12-15.

## Architecture in one paragraph

Boardmate is an Azure DevOps extension (Azure DevOps Services and Azure DevOps Server 2022 and newer). All of its code
runs in the user's browser, in the extension's iframes inside Azure DevOps. It calls the Azure DevOps hosts with the
user's own token and the AI provider the organization or the user chose with an API key. There is no Boardmate server,
database or telemetry: Hardyson receives nothing from the extension. Settings live in Azure DevOps Extension Data, the
chat in the browser's `sessionStorage`.

## Assets

| Asset | Where it lives | Why it matters |
|---|---|---|
| The user's Azure DevOps token | In memory, from the extension SDK | Acts as the user in Azure DevOps, with all of the user's permissions |
| A personal AI key | Extension Data, User scope (`boardmate-ai` / `personal`) | Spends the user's provider account; the user can read it |
| A shared AI key | Extension Data, default scope (`boardmate-ai` / `shared`) | Spends the organization's provider account; every user of the extension can read it |
| Work item, wiki, code and pull request content | Azure DevOps; in the browser's memory while a feature runs; sent to the AI provider | Can be confidential or contain personal data |
| Chat conversations and AI answers | The browser's `sessionStorage` | Contain the same content as above |
| Settings, templates, project context and shared Insights reports | Extension Data, default scope | Steer what the extension sends and shows |

## Trust boundaries

1. **The user's browser ↔ Azure DevOps.** On Services the token goes only to `dev.azure.com` and its `almsearch`,
   `vssps`, `extmgmt` and `analytics` hosts. On Server it goes only to the collection URL the page itself runs on,
   read from the SDK location service (rule 6). Azure DevOps enforces the user's permissions on every call (rule 9).
2. **The user's browser ↔ the AI provider.** Content the feature needs and the AI key go to the provider's address.
   For a shared OpenAI or OpenRouter key that address is fixed in the source; for a shared OpenAI-compatible server it
   is the address in the shared document, which every user sees and confirms (rule 2); for a personal key it is the
   user's own choice. The provider processes the content under the customer's own agreement with it.
3. **Extension Data scopes.** The default scope (organization-wide) is readable *and writable* by everyone who uses the
   extension in the organization, not only by administrators (measured live 2026-11-06). The User scope belongs to one
   user. Everything in the default scope is therefore input from any colleague, not from the administrator.
4. **Model output ↔ the UI and Azure DevOps.** The model's text is untrusted. It is rendered as text, and nothing it
   proposes is written before the user approves it.

Hardyson's own systems are not on any data path. The product site (`boardmate.hardyson.se`) is a static site and
receives nothing from the extension.

## Threats and mitigations

### A colleague redirects content through the shared setting

Anyone who can use the extension can write the shared `boardmate-ai` document.

- **Swapping the address.** For OpenAI and OpenRouter the address is fixed in the source and `parseSharedConnection`
  ignores any address in the document. The shared `openai-compatible` provider does carry an address in the document,
  so a colleague who can write it could point everyone at their own server and receive their content and key. This is
  mitigated by the per-user confirmation: the confirmation card shows the full address and nothing is sent until each
  user confirms, again after every change (rule 2, rule 3). The address must be `https:` (`http:` only to `localhost`,
  `127.0.0.1` and `[::1]`) and have no credentials, query or fragment. A shared `http://localhost` address means each
  user's browser calls their own computer.
- **Swapping the key or provider** (a key on the attacker's own provider account would let the attacker read colleagues'
  content in that account's logs). Each user stores the confirmed provider, model and address in plain text and a
  SHA-256 hash of the key in the User scope. When any of them is missing or differs, the client shows "The AI setting
  has changed" and sends no content until the user confirms (rule 3, `ConfirmCard`).
- **Hiding where content goes.** The UI always shows the provider and whether the key is personal or shared (rule 7).
- **Overriding someone's personal setting.** A personal setting is never read from or written to a shared scope, and
  it wins over the shared one (rule 5).

### The ADO token leaks

- The token is only sent to the page's own Azure DevOps addresses above (on Server, exactly the collection URL from the
  SDK location service, never `dev.azure.com`), never to an AI provider and never to an address from a scope ordinary
  users can write (rule 6).
- Every call with a credential sets `redirect: "error"`, so a redirect can't carry the token to another host (rule 6,
  `extension/src/api/redirect-guard.test.ts`).
- A token or key is never put in a query string; streaming uses `fetch` with headers (rule 13).

### An AI key leaks

- A key in the browser is readable by that user, and a shared key by every user of the extension. The product never
  claims otherwise (rule 1). A key that must stay secret from users belongs in a gateway, which is designed but not
  built.
- Beyond that, a key is never logged, put in a URL, kept in `localStorage` or `sessionStorage`, kept in component state
  after Save, or shown again (rule 1, `extension/src/ai-connection/key-guard.test.ts`).
- Nothing logs prompts, answers, tokens or keys; the browser sets no log sink (rule 10).

### Content goes somewhere it shouldn't

- No Boardmate server and no telemetry: the extension talks only to the Azure DevOps hosts and the chosen AI provider
  (rule 8). A new outgoing host needs an owner decision and an update to this file and the privacy policy.
- Send feedback opens a GitHub issue in a new tab, prefilled only with the surface, the version and whether an error
  was showing (never the message or any other on-screen text). Nothing is sent until the user submits the issue, and the template says the issue
  is public (`extension/src/feedback-open.ts`).
- When a connection or project setting can't be read, the feature shows an error and sends nothing (rule 18).
- Only the content a feature needs is sent, with caps on comments, linked items and field length (rule 10).
- Chat content stays in `sessionStorage` and dies with the tab. The only `localStorage` exception is test questions
  the user saves (rule 17).

### Prompt injection

Work item text, wiki pages, code, the user's chat text and the shared templates and project context can all contain
instructions aimed at the model.

- Fetched content and chat text are delimited and treated as data (rule 14).
- The model is not a security boundary (rule 15). It can only call a fixed allow-list of tools defined in code, each
  with its own parameter validation, scoped to the current project and run with the user's own token. There is no
  generic REST passthrough.
- The tools that change something only propose. Nothing is written before the user approves a card (rule 11). Every
  proposing tool has a quantity cap in code, the preview shows the size of the change, and destructive operations are
  not in the allow-list (rule 16).
- The renderer turns model text into text only: HTML is not interpreted and a markdown link shows only its text, so an
  answer can't create a link or load an image that carries content to another host (`extension/src/chat/markdown.tsx`).
- AI output is labeled as AI-generated with a disclaimer that it may be wrong (rule 12).

### Tampered shared documents

Templates (`prompt-templates-org`, `prompt-templates-project`), project settings, field roles, project context and the
shared Insights reports (`insights:<project>:<id>`) are in the default scope.

- None of them controls an address, a key, a permission or a write: those are fixed in code or confirmed by the user.
- A shared Insights report is untrusted on read: only known checks, statuses and roles are kept, the score is
  recomputed and the texts render as text (`extension/src/insights/shared-report.ts`). A tampered report can show a
  wrong result for that revision, never write to a work item.
- A tampered template or project context is a prompt-injection source, covered above: it runs with the user's own
  permissions, sends content only to the user's confirmed provider and writes nothing without approval.

### Shared storage is readable and writable by every user of the extension

Everything in the default scope (project settings, the organization's scope, project context, hidden templates,
organization and project prompt templates, Insights reports) can be read and written by any user of the extension
through Azure DevOps' REST API, whatever their role in the product or their access to the project.

- Insights reports hold check results and short texts written from the work item and its comments (decisions, open
  questions, check details). A user with no access to the project can still read them. Accepted limit.
- A changed setting or template takes effect for everyone without a confirmation. Only changes to the AI connection
  are confirmed. The controls above (nothing in them sets an address, a key or a permission; writes need approval)
  bound the damage. Accepted limit.

### A user bypasses the extension's own checks

Action caps, tool gating and the "which mode may users pick" choice run in the user's browser, so a user can change
them. That gains nothing beyond the user's own Azure DevOps permissions, which Azure DevOps enforces (rule 9).

### Supply chain

- The extension package is built and published by CI (`.github/workflows/ci.yml`). `npm audit` should have no high or
  critical findings at release.
- The extension asks for the scopes in `extension/vss-extension.json`. A new scope needs the same review as a new
  outgoing host.

## Limits

These are accepted and stated plainly:

- **A key in the browser is readable by its user.** A shared key is readable by everyone who uses the extension in the
  organization. Only a gateway can keep a key from users.
- **A confirmation makes a change visible, it doesn't prevent it.** Anyone who can write the shared document can still
  change it, and the client can't show who did. Users who confirm without reading are not protected.
- **Insights reports are readable by every user of the extension.** They are stored for the organization and can
  contain decisions, open questions and check details drawn from work item comments, also for people without access
  to that project.
- **Shared settings are writable by every user of the extension.** The "project admin" screens are a convenience, not
  access control: anyone with the extension could change project settings, the organization's scope, project context,
  hidden templates and prompt templates through the REST API, and the change applies to everyone without a
  confirmation.
- **Settings that limit users are policy, not control.** Any setting that limits which mode users may pick runs in the
  user's browser.
- **The AI provider sees the content.** What it does with it is governed by the customer's agreement with that
  provider, not by Boardmate.
- **Prompt injection can mislead an answer.** It can't make Boardmate write without approval or send content to a new
  host, but a user can still approve a misleading proposal.

## Review checklist

Before a release, check:

- [ ] No new outgoing host and no new scope, or the owner approved it and this file and the privacy policy say so.
- [ ] `key-guard.test.ts` and `redirect-guard.test.ts` pass.
- [ ] A changed shared setting still shows "The AI setting has changed" and sends nothing until confirmed (live).
- [ ] `npm audit` has no high or critical findings.
