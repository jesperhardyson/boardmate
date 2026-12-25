# Changelog

What's new in Boardmate for Azure DevOps, release by release. Only versions published on the
[Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=Hardyson.boardmate), publicly or as a
private test, are listed. The newest releases also appear as "What's new" on the Marketplace listing, and the full list
is at [boardmate.hardyson.se/changelog](https://boardmate.hardyson.se/changelog).

<!--
How to write an entry (read by the site, the Marketplace listing and the release check in CI):
- One section per release: `## [x.y.z] - YYYY-MM-DD`, newest first. Upcoming changes go under `## [Unreleased]`;
  rename it to the version and date when you publish.
- Optional short paragraph under the heading, then `### Added`, `### Improved` or `### Fixed` with `- ` bullets.
- Write for users: what they can now do or what works better. No internal names or pull request numbers.
- Publishing a version to the prod listing fails if this file has no `## [version] - date` entry for it.
-->

## [Unreleased]

The first public Preview of Boardmate on the Marketplace. Boardmate is free and open source (Apache License 2.0). It
has no server: everything runs in your browser inside Azure DevOps, and AI requests go straight to the AI provider you
choose.

### Added

- **Swedish**: an organization administrator can choose English or Swedish for everyone in **Organization settings ›
  Boardmate › Language**. Boardmate's pages, cards and messages then show in Swedish, and the AI uses the language
  when a question or work item gives it nothing to go by. Your own templates are sent as you wrote them.
- **Environment check**: the organization settings page shows whether it runs on Azure DevOps Services or Server, and
  whether the organization or collection, Search and Analytics are available, with one sentence for each that isn't.
  The setup checklist has a third step for it.
- **Test connection**: the AI connection panel can try what is in the form before you save it, and for your own AI
  server it says when the server needs to allow Boardmate's origin in its CORS settings.
- **Azure DevOps Server 2022 and newer**: Boardmate installs on Server as well as Services. On Server it talks only to
  your collection's own address. Wiki and work item search fall back to simpler searches when the Search extension
  is missing; code search needs it, and sprint and flow questions need Analytics. When one is missing the chat says
  the tool isn't available.
- **Your own AI server**: an organization administrator can share the address of an OpenAI-compatible server with
  everyone. The address must be https (http only to localhost), the key is optional, and the server must allow
  Boardmate's origin through CORS (the docs say which; for Ollama, set `OLLAMA_ORIGINS`). Everyone sees the full
  address and confirms it.
- **Your own AI key**: an organization administrator can share one OpenAI or OpenRouter key with everyone, or each
  person adds their own key for OpenAI, OpenRouter, Azure OpenAI or any OpenAI-compatible service such as LiteLLM.
  A personal key is stored under your own Azure DevOps account and only you can read it. Once the organization saves a
  shared key, everyone uses that one.
- Before a shared AI setting is used, and whenever it changes, each person confirms it; nothing is sent until they do.
- When the project's Boardmate settings can't be read, Boardmate shows an error with **Try again** and sends nothing.
- An answer the AI service breaks off shows as an error, never as a finished answer.
- A **Help** page in the Boards hub shows what Boardmate can do, where to find it and how to get unstuck, with search.
- **Send feedback** from the Boards hub, the sidebar and the field panel opens a prefilled GitHub issue that you can
  edit before you submit it.
- A chat in **Boards › Boardmate** that answers questions about your project from work items, their history, saved
  queries, the project wiki and Markdown docs in your repos, with source links.
- Paste a link to a page in your project's wiki and the chat reads that page.
- Changes suggested in the chat, such as field updates, new work items, sprints, moves and links, written only after you
  approve them, and multi-step plans for bulk changes.
- A **Boardmate** panel on the work item form with default, organization and project templates for descriptions,
  acceptance criteria, repro steps and more, with optional pinned wiki pages.
- **Ask Boardmate**, **Boardmate Insights**, **Boardmate: Break down** and **Boardmate: Test steps** in the menus on
  board cards, backlog rows and the work item toolbar, opening a sidebar with the work item as context.
- **Insights**: a spec health score with rule and AI checks, decisions and open questions from the comments, and the
  project's own checks.
- **Break down** to generate child work items, including linked test cases that come with test steps.
- **Write test steps** and **Improve test steps** for test cases, keeping shared steps and parameters as they are.
- Read-only access to code and pull requests in the chat, off until a project turns it on.
- Sprint history and flow in the chat from Azure DevOps Analytics: velocity, a sprint's burndown, cycle and lead time
  and throughput, as a short table and a small chart.
- Wiki pages written from the chat after you approve them: new pages, new versions and added sections, never over a
  page someone else just changed.
- The chat reads pull request comment threads, searches commits, reads text attachments such as logs, shows a work
  item as it was on a date and lists your recently changed or viewed work items.
- Comments suggested in the chat, with **@mentions** that notify the person, posted only after you approve them.
- Links from a work item to a **pull request, commit, branch or build** in the project, suggested in the chat.
- **Sprint capacity** in the chat: capacity per person and activity, days off and remaining work ("are we overbooked?").
- **Test plans** in the chat: list plans, suites and test cases, and approve adding test cases to a suite or a new
  suite.
- **Builds** in the chat, read-only: the latest builds, why a build failed, its failed tests and an excerpt of the
  failing step's log, when code is turned on for the project.
- Suggestion cards **stay in the conversation** with their status, also after a page reload in the same tab; a
  suggestion you hadn't decided on comes back expired and is never applied after a reload.
- **Questions from the assistant**: when a request can go several ways, the chat may ask one to three short
  multiple-choice questions in a card instead of guessing.
- **↑ in the chat input** brings back your earlier messages.
- Organization and project settings: the AI connection, which projects use Boardmate, sources, Insights checks,
  Break down types, and field mapping for custom processes.

## [0.9.0] - 2026-12-25
<!-- highlight: Private test before the Preview -->

A private test release, shared only with selected organizations, to try the production package before the first public
Preview. It isn't listed on the Marketplace.

### Added

- Everything planned for the first public Preview: the chat, field suggestions, Break down, Insights and test steps, on
  Azure DevOps Services and Azure DevOps Server 2022 and newer, in English or Swedish.
