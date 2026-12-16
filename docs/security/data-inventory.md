# Data inventory

What data Boardmate keeps, where, and what leaves the user's browser. The privacy policy and the site's legal pages are
drafted from this file ([`privacy-policy-requirements.md`](privacy-policy-requirements.md)); update it in the same PR as
any change to what is stored or sent. The threats and controls are in [`threat-model.md`](threat-model.md).

Last reviewed: 2026-12-15.

**Hardyson stores and processes no customer data.** The extension runs in the user's browser inside Azure DevOps. There
is no Boardmate server, database, log or telemetry, so nothing from the extension reaches Hardyson.

## Azure DevOps Extension Data

Microsoft stores these documents in the customer's own Azure DevOps organization. They are read and written with the
user's token through the extension SDK. The **default scope** is shared by the organization: everyone who uses the
extension can read and write it. The **User scope** belongs to one user.

Collection `boardmate-ai` (the AI connection, `extension/src/ai-connection/connection-store.ts`):

- `personal`, User scope: the user's own provider, model, address and API key.
- `confirmed`, User scope: the shared setting the user last confirmed: provider, model, address (`baseUrl`) and a
  SHA-256 hash of the key (not the key itself).
- `shared`, default scope: the shared provider, model and API key an administrator saved under Organization settings (Collection settings on Server) →
  Boardmate → AI connection. An address is kept for the `openai-compatible` provider only (https, or http to
  `localhost`, `127.0.0.1` or `[::1]`; no credentials, query or fragment) and is shown in full on each user's
  confirmation card.

Collection `settings` (default scope, `extension/src/host.ts`):

- `org`: which projects Boardmate is active in.
- `project:<projectId>`: whether the project is on.
- `capabilities:<projectId>`, `code:<projectId>`, `insights:<projectId>`: which sources and checks the project uses
  (documentation, repositories, Insights checks and work item types).
- `fieldroles:<projectId>`: the field mapping.
- `context:<projectId>`: the project context text written in the project settings and added to prompts.
- `insights:<projectId>:<workItemId>`: the latest Insights report for a work item (check results and short AI-written
  texts about the work item, which can include decisions and open questions taken from comments), shared so the same
  revision shows the same result. Read back as untrusted. Stored for the whole organization and readable by every user of
  the extension, including people without access to that project (accepted limit, see the threat model).

Collections `prompt-templates-org` and `prompt-templates-project` (default scope,
`extension/src/prompts/template-store.ts`): the organization's and the projects' prompt templates, as `tmpl:<id>` and
`tmpl:<projectId>:<id>`.

Removing a document, or uninstalling the extension, is done in Azure DevOps by the customer. Hardyson has no access to
it.

## The browser

`sessionStorage` (dies with the tab):

- The chat per project and per work item panel, with its suggestion cards and their status.
- The user's recent messages for ↑ recall (`boardmate.recall.v1.<projectId>`).
- The latest Insights report per work item, as a cache in front of the shared document.

`localStorage`:

- **Test questions the user saves** with "Save as test question" (`boardmate.testquestions.v1.<projectId>`,
  `extension/src/chat/test-questions.ts`): the question (≤ 1,000 characters), the answer's first tool name, and the
  previous question and answer (≤ 500 characters each), at most 200 per project. This is the one exception to rule 17;
  nothing is sent anywhere, and the export view shows exactly what is downloaded.
- UI preferences without content: favorite and recently used template ids with timestamps (`dt.prompts.*`), whether the
  templates help is open, and whether the hub's navigation is collapsed.

API keys are never kept in `localStorage` or `sessionStorage` (rule 1).

## What leaves the browser

- **To Azure DevOps** (on Services `dev.azure.com` and its `almsearch`, `vssps`, `extmgmt` and `analytics` hosts; on
  Server the page's own collection URL): the calls a
  feature makes, with the user's own token. Azure DevOps (Microsoft on Azure DevOps Services; your own server on
  Azure DevOps Server) is the customer's own platform.
- **To the AI provider** (the personal or shared setting; OpenAI, OpenRouter or an OpenAI-compatible server at the
  address the administrator entered for a shared key, also Azure OpenAI or any OpenAI-compatible https address for a
  personal key; http only to localhost): the API key, the prompt and the content the feature needs, for example work
  item fields and comments, linked items, wiki pages, code and pull request content, and the chat. The provider
  processes it under the customer's own agreement with it; the region is the provider's.
- **To GitHub, only when the user submits an issue:** Send feedback opens a new tab with a prefilled public issue
  (`extension/src/feedback-open.ts`): where it was opened from, the extension version and whether an error was showing
  (a fixed yes, never the message or any other on-screen text). The user sees and can edit all of it, and nothing is sent unless the user submits it.
- **Links the user opens** (documentation, the product site) carry no content.

Nothing else: no analytics, telemetry or error reporting in the extension.

## The product site

`boardmate.hardyson.se` is a static site, separate from the extension, hosted on GitHub Pages. It sets no cookies and
has no analytics; GitHub processes visitors' IP addresses and request details to serve the pages, and Hardyson does not
receive those logs. It receives nothing from the extension.

## Support email

Messages to support@hardyson.se are kept in the support mailbox as long as needed to handle them. That is the only
personal data Hardyson holds about users, and only what the sender chose to write.
