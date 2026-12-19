# Boardmate for Azure DevOps

**Your AI teammate in Azure Boards.** Boardmate writes and sharpens work items, breaks features into children, writes test steps, checks specs before they reach the sprint, and answers questions from your backlog, wiki and code. It runs entirely inside Azure DevOps, in your browser, with your own AI key. Boardmate is free and open source.


## What you get

### A chat that knows your project
Ask "what's blocking the checkout epic?" or "summarize what changed in sprint 14" and get an answer with clickable `#id` links and source chips. The chat reads work items, queries, sprints, the project wiki, Markdown files in your repos, pull requests, always with **your own permissions**. It shows **sprint history and flow from Analytics** (velocity, burndown, cycle and lead time, throughput) as a table and a small chart, and can draft **wiki pages** such as release notes or a decision log entry. It can also suggest changes: new work items, field updates, comments, links, moves, wiki pages and multi-step plans. **Nothing is written until you approve it.**

![The Boardmate chat in Boards listing the stories under a feature that lack acceptance criteria, with linked work item chips](images/screenshots/hub-chat.png)

### Boardmate on every card, row and work item
Right-click a board card or a backlog row, or open a work item's **…** menu: **Ask Boardmate**, **Boardmate Insights** and **Boardmate: Break down** open a side panel with the work item (and its parent and children) as context. Select several items to ask about all of them at once.

### Better work items, right on the form
The Boardmate panel on the work item form suggests a description, acceptance criteria or repro steps, rewrites a draft in a clearer voice, or summarizes a long thread. Pick from a prompt library with organization and project templates, compare the current text with the suggestion, then apply it.

![Write description on a user story, showing the current text above the suggested description](images/screenshots/field-suggestion.png)


### Break down work item
**Break down** turns a feature or story into reviewable child items, or into linked test cases that come with real test steps. It works with Agile, Scrum, CMMI, Basic and your own inherited processes: every parent → child pair your backlog allows is on from the start, and you can narrow them and map custom fields per project.

![Break down work item on a feature with ten suggested user stories ready to create](images/screenshots/break-down.png)


### Insights before the sprint starts
Insights scores spec health, lists the decisions made and the open questions with their sources, and runs your project's own review rules. The analysis is saved per revision, so everyone sees the same result until the work item changes. The rule checks work without AI.

![Boardmate Insights on a user story: spec health 57 of 100 with three things to fix and a decision](images/screenshots/insights.png)


### Test steps that Test Plans can run
On a test case, **Write test steps** suggests real steps — action and expected result — from the test case and the requirement it tests, without repeating what other test cases already cover. **Improve test steps** rewords and completes existing steps row by row, keeps shared steps and @parameters untouched, and checks that nobody changed the steps in the meantime before it writes.

![Improve test steps on a test case, with changed, new and unchanged steps and the shared steps kept as they are](images/screenshots/test-steps.png)


## Bring your own AI, with no Boardmate server

- **Your AI provider, your key.** An organization admin can share one OpenAI or OpenRouter key, or the address of your own OpenAI-compatible server, with everyone, or each person adds their own key for OpenAI, OpenRouter, Azure OpenAI or any OpenAI-compatible endpoint such as LiteLLM. A personal key is stored under your own Azure DevOps account, and only you can read it.
- **Know what a shared key means.** Everyone who uses Boardmate in the organization can read a shared key, so use a key made only for Boardmate with a spending limit. Each person confirms the shared setting before anything is sent, and again when it changes.
- **No server, nothing to us.** Boardmate has no server of its own. Work items, wiki pages and code go only to Azure DevOps and to the AI provider you chose. There is no telemetry and no analytics; we never see your content, your keys or your usage.
- **Your permissions, enforced in code.** Every read and write runs with the signed-in user's own Azure DevOps token, through a fixed list of operations. Destructive operations such as deleting projects or mass deletes are not available at all.

## In English or Swedish

An organization admin chooses English or Swedish for everyone in **Organization settings → Boardmate → Language**. Boardmate's own text follows it on every page, and the AI answers in the language of the question or the work item, falling back to the organization's language.

## Free and open source

Boardmate is free for every organization, with no trial, license or seat count. You pay only your AI provider, for what its models use. The source code is published under the Apache License 2.0.

## Get started in three steps

1. **Install** Boardmate in your organization from this page.
2. **Connect your AI.** An organization admin shares one key in **Organization settings → Boardmate → AI connection**, or each person adds their own key the first time they use an AI feature.
3. **Open Boards → Boardmate** and ask your first question, or open any work item and use the Boardmate panel.

The full guide is at [boardmate.hardyson.se/get-started](https://boardmate.hardyson.se/get-started), and step-by-step guides for every feature are in the [documentation](https://boardmate.hardyson.se/docs). See what changed in each version in the [changelog](https://boardmate.hardyson.se/changelog).

<!-- whats-new:start -->
<!-- whats-new:end -->

## Requirements

- Azure DevOps Services (cloud), or Azure DevOps Server 2022 and newer (on-premises). Older Server versions are not supported.
- On Server, code search needs the Search extension on the server, and sprint and flow questions need Analytics; without them the chat says the tool isn't available. Wiki and work item search fall back to simpler searches when Search is missing.
- An AI provider reachable from the browser, with a model that supports tool calling for the chat. A hosted provider needs an API key over HTTPS; your own server may need no key, and can use https or http to localhost.

## Support

Use **Send feedback** in Boardmate to report a bug or share an idea, email [support@hardyson.se](mailto:support@hardyson.se), or visit [boardmate.hardyson.se/support](https://boardmate.hardyson.se/support). Boardmate is made by Hardyson, Sweden. See the [terms](https://boardmate.hardyson.se/legal/terms) and the [privacy policy](https://boardmate.hardyson.se/legal/privacy).
