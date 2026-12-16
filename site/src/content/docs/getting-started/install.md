---
title: Install from the Marketplace
seoTitle: "Install Boardmate from the Visual Studio Marketplace"
description: Add Boardmate, free, to your Azure DevOps organization from the Visual Studio Marketplace.
order: 1
---

Boardmate is an extension for **Azure DevOps Services** (dev.azure.com) and **Azure DevOps Server 2022 and newer**. You install it once per organization, and it
shows up in Boards, on the work item form and in the settings pages. Nothing is installed on anyone's computer, and
Boardmate is free.

## Before you start

- You need an Azure DevOps Services organization, or a collection on Azure DevOps Server 2022 or newer. Older Server versions are not supported.
- Installing needs the **Project Collection Administrator** or organization **Owner** role. Other users can request the
  extension, and an administrator approves the request.
- The AI features need a key for an AI provider: one shared key for the organization, or each person's own. See
  [Connect your AI provider](/docs/getting-started/ai-provider/).

## Install

1. Open [Boardmate for Azure DevOps](https://marketplace.visualstudio.com/items?itemName=Hardyson.boardmate) on the
   Visual Studio Marketplace.
2. Select the install button on the listing, pick your organization and confirm.
3. Open your organization in Azure DevOps. Boardmate now appears under **Organization settings**, **Project settings**,
   **Boards** and on the work item form.

## Install on Azure DevOps Server

Azure DevOps Server 2022 and newer works the same way once the extension is installed.

- **The server can reach the Marketplace:** use the steps above and pick your collection.
- **The server is offline:** download the `.vsix` file from the Marketplace listing, then in your collection open
  **Collection settings › Extensions › Browse local extensions** and upload it.

On Server, Boardmate calls only your collection's own address, and nothing goes to dev.azure.com. Two features need
other extensions to be on:

| For | The server needs |
|---|---|
| Searching code | The **Search** extension |
| Sprint and flow questions | **Analytics** |

Wiki and work item search still work without Search, with simpler searches. When code search or Analytics is
missing, the chat tells you the tool isn't available and keeps answering from what it can read.

## Next

[Connect your AI provider](/docs/getting-started/ai-provider/) so the AI features can answer.
