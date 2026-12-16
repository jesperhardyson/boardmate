---
title: Insights and spec health
seoTitle: "Check work item spec health with AI"
description: Check a work item's spec health, see decisions and open questions from the comments, and get help with what's missing.
order: 4
---

Insights reviews a work item before it reaches the sprint. Open it from **Insights** at the top of the field panel's
**More options** menu (the number shows how many things need attention) or from **Boardmate Insights** in the menus.

![Boardmate Insights on a user story: spec health 57 of 100 with three things to fix and a decision](/screenshots/insights.png)

## What it shows

- **Spec health**, a score from 0 to 100, with the checks behind it.
- **Decisions** and **open questions** found in the comments, each with a link to its source. **Ask the assistant**
  takes an open question to the chat.
- **Custom checks**: the project's own reviews.

## Rule checks and AI checks

The **rule checks** need no AI and show immediately. The **AI analysis**
fills in the rest; while it runs, the remaining checks show as gray placeholders. The analysis only runs when the
Insights tab opens. Checks that review a field the type doesn't have are left out and don't affect the score.

## Fix what's missing

- **Help me** on a failed check asks the chat to help you fix it.
- **Write suggestion** (when you opened Insights from the field panel) runs the field's template in the form.

## Saved per revision

The analysis is saved for everyone in the organization until the work item changes, so the same revision shows the same
result, with when it was made ("Analyzed …"). **Analyze again** runs it again. If an approved change updates the work
item, the tab says the analysis needs to run again.

The saved report is stored in the organization's extension data and is **readable by everyone who uses the extension in
the organization**, including people without access to this project. It contains the check results and short texts
written from the work item and its comments, such as decisions and open questions.

<div class="callout callout-note">

A project admin can turn Insights off, choose the checks and choose work item types under **Insights** in the project
settings.

</div>
