---
title: FAQ
seoTitle: "Boardmate FAQ: versions, AI providers, data and cost"
description: Short answers about versions, AI providers, data, approvals, cost and feedback.
order: 2
---

## Which Azure DevOps versions are supported?

Azure DevOps Services (dev.azure.com) and Azure DevOps Server 2022 and newer. Older Server versions are not supported. See
[Install from the Marketplace](/docs/getting-started/install/).

## What does Boardmate cost?

Nothing. Boardmate is free, with no trial, license or purchase. You pay your AI provider for what its models use, under
your own agreement with it.

## Do we need our own AI key?

Yes. Either an administrator saves one shared key for the organization (OpenAI, OpenRouter or your own OpenAI-compatible server), or each person adds their
own key (OpenAI, OpenRouter, Azure OpenAI or an OpenAI-compatible service with streaming and tool calls). See
[Connect your AI provider](/docs/getting-started/ai-provider/).

## Is our content stored?

No. Boardmate has no server: it runs in your browser, and work items, wiki pages and code go only to Azure DevOps and
to the AI provider of the key in use. Hardyson receives no content, usage data or telemetry. See
[Data, permissions and the AI provider](/docs/security/data-and-permissions/).

## Can the assistant change things on its own?

No. Every change is a suggestion card or a plan, and nothing is written until a user approves it, with that user's own
permissions.

## What changed in the latest version?

Every release is listed in the [changelog](/changelog/), and the newest ones also appear as "What's new" on the
Marketplace listing.

## How do we report a bug or suggest something?

Choose **Send feedback** in the Boards hub's menu, the Boardmate sidebar or the field panel. It opens a new GitHub issue
with technical details filled in; nothing is sent until you submit it. The issue is public, so leave out confidential
content.

## Something else?

Email [support@hardyson.se](mailto:support@hardyson.se) or visit [Support](/support/).
