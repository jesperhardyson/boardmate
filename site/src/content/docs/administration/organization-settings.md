---
title: Organization settings
seoTitle: "Organization settings: AI connection, projects and templates"
description: The setup checklist, the AI connection, which projects use Boardmate, the language, and organization templates.
order: 1
---

Organization administrators find Boardmate under **Organization settings › Boardmate** (**Collection settings** on Server). The page is a set of panels
that expand with a click.

## Setup checklist

A checklist at the top shows the setup steps: choose how people reach AI, choose which projects use Boardmate, and
read the environment check. It hides once the first two are done.

## Environment

Says whether the page runs on Azure DevOps Services or Server, and checks that the organization (collection on Server)
is reachable and whether **Search** and **Analytics** are available. Each shows as available, **Missing** or
**Couldn't be checked**, with one sentence. Without Search, code search is unavailable; wiki and work item search fall
back to simpler searches. Without Analytics, sprint history and flow questions are unavailable. On Server, ask your administrator to install
the missing extension. **Couldn't be checked** often means you lack permission, so it isn't the same as missing.

## AI connection

How people reach your AI service: **Personal keys** (each person adds their own; nothing to set up here) or a
**Shared key** (one key for everyone, saved here once, with OpenAI, OpenRouter or your own OpenAI-compatible server).
Once a shared key is saved, it is the one everyone uses: personal keys are ignored. The panel says plainly who can read
the key: everyone who uses Boardmate can read a shared key. Each person confirms a shared setting, including the server address, before anything is
sent, and again when it changes. **Test connection** tries the form without saving it. For your own server, if the browser can't reach it, allow
this page's origin in the server's CORS settings. Setup is described in
[Connect your AI provider](/docs/getting-started/ai-provider/).

## Which projects

**Projects decide**, **All projects** or **Selected projects** (with search, **Select all** and **Clear all**). The
change is saved with **Save** at the bottom. **Project overview** shows, per project, whether it is activated and what
it has turned on: Insights, Break down, sources and templates. The table changes nothing; the project name opens its
settings in a new tab.

## Language

**English** or **Svenska** (Swedish) for everyone in the organization (the collection on Server), saved with **Save** at
the bottom. Boardmate's own text then shows in that language on every page: the chat, the field panel, the sidebar,
the dialogs and the settings pages. People see the change the next time they load a page.

The language also guides the AI: it answers in the language of the question or the work item, and uses the
organization's language only when the text gives it nothing to go by. Your own templates are sent as you wrote them;
the default templates' names and descriptions are shown in the organization's language.

Before Boardmate has read the setting, and when it can't read it, it shows English.

## Organization prompt templates

The same list as in a project, with the organization's templates and the default ones. **Copy** turns a default
template into an organization template. Wiki pages are pinned per project, so organization templates have none.
**Test run** first picks a project, then a work item in it. "Hidden in N projects" says how many projects hide a
template.
