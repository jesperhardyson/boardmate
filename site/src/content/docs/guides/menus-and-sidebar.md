---
title: Boardmate in menus and the sidebar
seoTitle: "Open Boardmate from cards, backlogs and work items"
description: Open the chat, Insights, Break down or Test steps from a card, a backlog row or the work item toolbar.
order: 3
---

Boardmate adds four items to the **…** menu on cards on sprint and Kanban boards, on rows in backlogs and query results,
and in the work item's toolbar:

| Item | What it opens |
|---|---|
| **Ask Boardmate** | The chat, with the work item as context |
| **Boardmate Insights** | Spec health, decisions and open questions |
| **Boardmate: Break down** | Suggested child work items |
| **Boardmate: Test steps** | Write or improve a test case's steps, in its own side panel |

## The sidebar

The first three open the **Boardmate sidebar** on the right, with the tabs **Chat**, **Insights** and **Break down**.
The header shows the work item's number (a link), title, type, state, iteration and parent. Press <kbd>Esc</kbd> or the
close button to close it.

- **Chat** starts from the work item; the line at the top says what it knows, for example "Context: #51, its parent #47
  and 3 children".
- **Insights** works as on the work item form. See [Insights and spec health](/docs/guides/insights/).
- **Break down** works as the form's tab. See [Break down work items](/docs/guides/break-down/).

<div class="callout callout-note">

Extensions can't refresh the board. After an approved change or new children, refresh the board to see them.

</div>

## Several work items

Select several rows in a backlog or in query results and choose a Boardmate item. With several work items selected,
every item opens the chat with all of them as context (at most 20), with starters such as "Compare these 3 items".
Insights and Break down work on one work item at a time: pick one with the chips in the sidebar.

## Only the current project

The sidebar works on work items in the current project. If you open it on a work item from another project, for
example from a query across projects, it says so and loads nothing. Open the work item from its own project.
