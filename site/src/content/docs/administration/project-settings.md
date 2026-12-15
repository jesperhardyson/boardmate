---
title: Project settings
seoTitle: "Project settings: features, sources and templates"
description: Turn Boardmate on for a project and set up Insights, Break down, sources, templates, fields and code access.
order: 2
---

A project admin opens **Project settings › Boardmate**. The page has **Activation** at the top and five panels that
expand with a click. Each panel shows a summary even when collapsed.

<div class="callout callout-note">

Changes are saved together with **Save** at the bottom, which shows how many changes are unsaved; **Undo** discards
them. If part of it can't be saved, the line says which, and the rest is saved. When Boardmate is off for the project,
the panels are gray: the settings are kept but not used.

</div>

## Activation

Turns Boardmate on or off for the project when the organization has chosen **Projects decide**. See
[Choose which projects](/docs/getting-started/projects/).

## Insights

Turn Insights on or off, choose which checks run and for which work item types. See
[Insights and spec health](/docs/guides/insights/).

## Break down work item

One card per parent type with the child types Boardmate may generate. Every pair is on until you save a choice. Also
**Max suggestions per run** (3, 5, 8 or 10) and whether children **inherit area and sprint from the parent** (off: the
project's root area and iteration). See [Break down work items](/docs/guides/break-down/).

## Sources

What the chat may read, with what is in the project (wikis with their page count, repos with their number of `.md`
files):

- **Project wiki**: on by default.
- **Azure DevOps help** (Microsoft's documentation): shown as **Unavailable**; it isn't built into this version.
- **Markdown in repos**: off by default, because repo documentation sometimes contains sensitive information.
- **Code and pull requests**: off by default; choose the repos and whether the assistant may read the changes in a pull
  request. See [Code and pull requests](/docs/guides/code-and-pull-requests/).

## Prompt templates

The project's, the organization's and the default templates, with **All**, **Default**, **Organization** and
**Project** filters. Hide, copy or write templates here. See
[The field panel and templates](/docs/guides/field-panel/#write-your-own).

## Fields and roles

A table of which field is the description, acceptance criteria, repro steps, priority and size for each work item type.
Click a cell to choose another field or **None**; **Reset** brings back the suggestions for the type. This is how
custom processes and renamed fields work with Boardmate.
