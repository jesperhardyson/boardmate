---
title: Data, permissions and the AI provider
seoTitle: "Data, permissions and privacy for AI in Azure DevOps"
description: What Boardmate stores and where, why it can never see more than you, and what your AI provider receives.
order: 1
---

## Your permissions, always

Every read and write runs with the signed-in user's own Azure DevOps token. The assistant can never see or do more than
you can, and only in the current project. Nothing is written to Azure DevOps until a user approves it, and the chat can
read code and pull requests but never change them. The extension asks to read Analytics (for velocity, burndown and
flow) and to write wiki pages (only the pages you approve in the chat).

## No Boardmate server

Boardmate runs entirely in your browser, inside Azure DevOps. It has no server of its own, and Hardyson receives no
content, usage data or telemetry. Your browser talks to only two kinds of services:

- **Azure DevOps**, with your own sign-in: on Services its Microsoft addresses, on Server your collection's own address.
  Your Azure DevOps token is never sent anywhere else.
- **The AI provider** in your personal key or in your organization's shared key, with that key. That can be your
  organization's own AI server.

## What is stored, and where

Work items, wiki pages and code are read to answer you and are not stored by Boardmate, with one exception: the
Insights report (below). What Boardmate keeps is stored in Azure DevOps or in your browser:

- **In Azure DevOps' extension data:** the AI connection (a personal key under your own account, or the organization's
  shared key), project settings, field mapping and prompt templates.
- **Insights reports, also in extension data:** the latest report for each analyzed work item is saved so the same
  revision shows the same result. It holds the check results and short texts written from the work item and its
  comments, such as decisions, open questions and check details. It is stored for the whole organization and
  **readable by everyone who uses the extension in it**, including people who have no access to that project.
  Don't run Insights on work items whose content must not leave the project.
- **Shared settings can be changed by any user of the extension.** Project settings, the organization's scope, project
  context and prompt templates are in the same shared storage. Anyone who uses the extension could change them through
  Azure DevOps' REST API, and the change takes effect for everyone without a confirmation. Boardmate treats them as
  untrusted: they never set an address, a key or a permission.
- **In your browser tab:** the chat conversation, which is gone when you close the tab.
- **In your browser:** test questions you choose to save yourself, until you clear them.

## Who can read the AI key

A key used from the browser can be read by the people who use it:

- A **personal key** is stored under your Azure DevOps account, and only you can read it.
- A **shared key** can be read, and replaced, by everyone who uses Boardmate in the organization, with the browser's
  developer tools. Use a key made only for Boardmate and set a spending limit at the provider.

When the shared setting changes, each person sees what changed and confirms it before anything more is sent. For a
shared OpenAI-compatible server, the confirmation shows the full server address, so nobody's content goes to a new
address without their say.

## What the AI provider sees

AI requests go from your browser straight to the provider of the key in use, so where they are processed depends on
that provider and its region. Under each AI feature, Boardmate shows which provider your content goes to and whether
the key is personal or shared. To answer, the provider receives what the feature needs: for example the question, the
work items or documentation the assistant read for it, and the project context. Your agreement with the provider covers
how it handles that data.

<div class="callout callout-tip">

Repo documentation and code are off by default. A project admin turns them on per project under **Sources**.

</div>

## Removing your data

Boardmate holds no copy of your data, so there is nothing to request from Hardyson. To remove a key, use **Remove key**
(**Remove setting** when no key is saved) in the AI connection, which removes the whole saved setting, and revoke the key at your provider. Settings and templates are removed in the settings pages.

## Legal

- [Privacy Policy](/legal/privacy/)
- [Data Processing Agreement](/legal/dpa/)
- [Terms of Service](/legal/terms/)
