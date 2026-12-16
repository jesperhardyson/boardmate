---
title: Test steps
seoTitle: "Generate test steps in Azure DevOps Test Plans with AI"
description: Write new test steps or improve existing ones in a test case's Steps field, with shared steps and parameters kept as they are.
order: 6
---

Boardmate writes real test steps into a test case's **Steps** field (the table Test Plans runs), never into the
description. Open it from the field panel's **Write test steps** row (**Improve test steps** when the test case already
has steps) or from **Boardmate: Test steps** in the menus. It opens in its own side panel.

![Improve test steps on a test case, with changed, new and unchanged steps and the shared steps kept as they are](/screenshots/test-steps.png)

## Write test steps

When the test case has no steps, Boardmate suggests them from the test case's title and description, the requirement it
tests (its description and acceptance criteria) and the titles of the requirement's other test cases, so their scenarios
aren't repeated. Edit a cell to change it, uncheck a step to leave it out, and select **Use N steps**.

## Improve test steps

When the test case has steps, every row is tagged **Unchanged**, **Changed** (the old text struck through above the
new), **New** or **Shared steps**. Uncheck a change to keep the original, or a new step to leave it out. **Show**
filters the rows. **Use N changes** writes them.

<div class="callout callout-note">

Shared steps and `@parameters` are always kept as they are. Edit shared steps in their own work item.

</div>

## How it writes

- The steps are written straight to the saved work item with your own permissions.
- Only if nobody changed the steps since the suggestion. If someone did, the panel says "The steps changed — run again"
  and writes nothing.
- **Undo** puts the previous steps back.
- Save your changes in the form first; with unsaved changes the panel asks you to save before it opens.

From the field panel the form reloads after a write; from a board or the menu, reload the work item to see the steps.

## Limits

- Test steps only work on types with the Steps field (test cases); elsewhere the panel says "Test steps are for test
  cases."
- If the existing steps use a format Boardmate can't read, nothing is suggested or written.
- The default template **Write test purpose** fills the description with the purpose and preconditions, never steps.
