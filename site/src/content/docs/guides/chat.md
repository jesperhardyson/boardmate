---
title: The chat in Boards
seoTitle: "AI chat for Azure Boards work items, wiki and code"
description: Ask about your project, reference work items, read sources, and approve the changes and plans the assistant suggests.
order: 1
---

The chat lives in **Boards › Boardmate**. It answers questions about the project, looks things up for you and suggests
changes that you approve. The same assistant opens from a work item's menus, starting from that work item (see
[Menus and the sidebar](/docs/guides/menus-and-sidebar/)).

![The Boardmate chat in Boards listing the stories under a feature that lack acceptance criteria, with linked work item chips](/screenshots/hub-chat.png)

## Ask questions

Ask in plain words. The assistant can read work items and their history (who changed what and when), saved queries,
sprints and documentation. When it lists work items, they appear as a **list card** with state, #id, title and type;
click a row to open the work item. After an answer, two or three **suggested follow-up questions** often appear as
buttons. A click sends it as a normal question.

## Reference work items and people

- <kbd>#</kbd> opens a list of work items: first the ones in the conversation, then search results in the project.
  Use the arrow keys and <kbd>Enter</kbd>, or click. <kbd>Esc</kbd> closes the list.
- <kbd>@</kbd> opens a list of people, with **@me** first.
- Your picks show as chips under **Referencing**; × removes one.

## Sources in answers

Answers based on documentation get **source chips** under the answer that open the page used. The sources are:

- the project wiki, including published code wikis
- Markdown files (`.md`) in the project's repos

The wiki is on by default; repo documentation is off until a project admin turns it on under **Sources** in the project
settings. Microsoft's Azure DevOps documentation isn't built into this version. The assistant only reads what you have access to.

## Suggestions you approve

The assistant can suggest changes, but **does nothing until you approve**. Each suggestion is a card with **Approve**
and **Cancel**, and you can edit the card first. It can suggest to:

- change fields, such as title, description, state, priority, tags or assignee
- create work items, several at once and under a parent
- create sprints and areas
- move work items to another sprint or area, with or without their children
- link work items as parent, child or related, or remove a link
- comment on a work item, mentioning people so Azure DevOps notifies them
- link a work item to a pull request, commit, branch or build, and add test cases to a suite
- write a wiki page: a new page, a new version of a page, or a section added at the end

Comments, links, test plan and wiki suggestions work in the hub and the sidebar alike. A wiki page is saved only if
nobody changed it after the assistant read it; otherwise the card says "The page changed — run again" and nothing is
written.

Every card **stays in the conversation** under its answer, looking as it did. Once you decide, the buttons give way to a
status: **Applied** (with the time and links), **Discarded**, **Replaced by a newer suggestion** (a later answer
suggested the same kind of change for the same thing, or a new plan), **Partly applied** or **May have been applied**.
Older cards beyond the newest 30 shrink to one line. Cards and their status are kept when you reload the page in the
same tab; a suggestion you hadn't decided on comes back as **Not applied — suggestion expired** and is never applied
after a reload. If a rewritten description contains images, the card shows where each one ends up, and says if one would
be lost.

## Questions from the assistant

When a request can go several ways and the choice matters, the assistant may ask one to three short questions in a
card (Boards hub only) instead of guessing; never about things it can look up, such as sprints, types, people or
fields. Pick an option, write your own under **Other**, **Skip** to let it decide, or **Cancel questions**. With the
card focused, <kbd>1</kbd>–<kbd>5</kbd> pick, <kbd>Enter</kbd> goes on and <kbd>Esc</kbd> cancels. You can also answer
in your own words in the input.

## Your earlier messages

<kbd>↑</kbd> in an empty input (or with the cursor at the start) brings back your earlier messages; <kbd>↓</kbd> goes
forward and back to your draft. The last 50 per project are kept in the tab only.

## Plans and bulk changes

Larger changes in several steps become a **plan**, for example "Create Sprint 9 and move the open bugs there" or "Close
sprint 11". The top of the plan says what it does ("28 work items moved", "Nothing is deleted") and the steps are listed
in order.

1. Review the steps. Turn one off with **Include in plan**; steps that depend on it go with it.
2. Under **Show work items**, uncheck any work item you want to leave out.
3. Select **Run plan**. If more than ten work items change, you confirm once more.

Each step shows its progress; keep the tab open. **Cancel the rest** stops after what is running, **Retry failed**
reruns the work items that couldn't be changed, and **Reject** discards the plan without changes.

<div class="callout callout-note">

A plan changes at most 100 work items; with more, the assistant asks you to narrow the selection. "Close sprint 11"
moves what isn't done to the next sprint and closes nothing unless you ask for that too.

</div>

## Sprint history and flow

Ask "What was our velocity over the last six sprints?", "Show the burndown for the current sprint" or "What are our
cycle and lead times for bugs this quarter?". The numbers come from Azure DevOps **Analytics** as a short table and a
small chart below the answer:

- **Velocity**: completed work items and points per finished sprint, for the default team or a team you name.
- **Burndown**: remaining work, points and open work items per day in a sprint, with an ideal line.
- **Flow**: cycle and lead time (median and 85th percentile), throughput per week and the oldest items in progress.

<div class="callout callout-note">

Analytics must be on for the project, and you need the **View analytics** permission. Without it the assistant says
Analytics isn't available; it never shows zeros instead.

</div>

## More you can ask

- "Read the log attached to #4120": text attachments (log, txt, md, csv, json, xml, yaml) up to 256 KB.
- "What did #4120 look like on October 1?": a work item as it was on a date.
- "Show the work items I changed recently" or "…looked at recently".

## When the AI service doesn't answer

The chat says what happened and what you can do: **Try again** (with a countdown if the service is busy), start a new
conversation if it got too long for the model, or fix the key or model: your own with **Change key**, the shared
one through an administrator. See
[Troubleshooting](/docs/troubleshooting/common-issues/).
