---
title: Code and pull requests
seoTitle: "AI chat over code and pull requests in Azure Repos"
description: Let the chat read code and pull requests in repos the project picks. Read-only, and off by default.
order: 7
---

When a project turns it on, the chat can read code and pull requests. It never changes anything in the code or in pull
requests.

## What you can ask

- "Which pull requests are waiting for my review?" (including ones waiting for your team)
- "Which PRs belong to #4120?"
- "Summarize PR 812" or "What changed in ReportExporter.cs?" (the second needs the project to allow reading changes)
- "Where in the code is the PDF created?" or "Show the file ReportExporter.cs"
- "What's still open in the review of PR 812?" (the comment threads with file, line and the latest replies)
- "Which commits mention login since October 1?" or "What did Anna commit last week?"

Answers come as cards with links to Azure DevOps.

## Turn it on

A project admin opens **Project settings › Boardmate › Sources**, section **Code and pull requests**, turns it on,
chooses the repos and decides whether the assistant may read the changes in a pull request. Save with **Save**.

## What the assistant can see

- Only what you yourself have access to.
- Only the repos the project has chosen.
- Values that look like passwords and keys are hidden before the AI or a card sees them.

<div class="callout callout-tip">

Markdown documentation in repos is a separate source under **Sources**, also off by default. See
[The chat in Boards](/docs/guides/chat/#sources-in-answers).

</div>
