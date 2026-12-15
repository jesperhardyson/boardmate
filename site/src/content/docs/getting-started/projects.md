---
title: Choose which projects
seoTitle: "Choose which Azure DevOps projects use Boardmate"
description: Decide which projects use Boardmate, then turn on the features and sources each project needs.
order: 3
---

Boardmate can be on in every project, in the ones you pick, or wherever a project admin turns it on.

## In the organization

Open **Organization settings › Boardmate › Which projects** (**Collection settings** on Server) and choose:

- **Projects decide**: each project turns Boardmate on in its own settings.
- **All projects**: on everywhere.
- **Selected projects**: pick projects from a list, with a search box, **Select all** and **Clear all**. Next to each
  project a short line says what it has turned on.

Save with **Save** at the bottom of the page. **Project overview** on the same page shows what each project has turned
on; the project name opens that project's settings in a new tab.

## In each project

A project admin opens **Project settings › Boardmate**. **Activation** is at the top, followed by panels for
**Insights**, **Break down work item**, **Sources**, **Prompt templates** and **Fields and roles**. The ones most
projects look at first:

- **Sources**: the project wiki is on by default. Markdown files in repos,
  and code and pull requests, are off until you turn them on.
- **Fields and roles**: which field is the description, acceptance criteria, repro steps, priority and size for each
  work item type, including custom processes and types.

All panels are described in [Project settings](/docs/administration/project-settings/).

## Give the assistant some context

In **Boards › Boardmate › Project context**, the team can write down conventions, domain terms and other background.
The text is shared with the chat and the field panel in this project, so answers fit how you work. Everyone with access
to the project can see it.

## Next

[Ask your first question](/docs/getting-started/first-question/).
