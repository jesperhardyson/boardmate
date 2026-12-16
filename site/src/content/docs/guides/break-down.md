---
title: Break down work items
seoTitle: "Break down work items into tasks and test cases with AI"
description: Generate child work items, such as tasks under a story or test cases with steps for a requirement, and create the ones you want.
order: 5
---

The **Break down work item** tab on the work item form (and **Boardmate: Break down** in the menus) suggests children
for a work item: tasks under a user story, stories under a feature or test cases for a requirement.

![Break down work item on a feature with ten suggested user stories ready to create](/screenshots/break-down.png)

## Steps

1. Save the work item first.
2. Choose **Type to generate** and, if you like, a **Focus**, for example "focus on error handling".
3. Select **Generate**. Click a title to change it, and check the suggestions you want.
4. Select **Create** and confirm.

The children are created under the work item and get its area and iteration, unless the project has turned that off.
Test cases are linked as **Tests / Tested By**.

## Test cases with steps

Suggested test cases come with real test steps: click **N steps ▾** to see them. The steps go into each test case's
**Steps** field, and its description gets the purpose of the test and its preconditions.

## Which types you can generate

The type pairs come from the backlog levels in the project's default team (Epic → Feature → User Story → Task, plus
test cases under the requirement level and the lowest portfolio level). Every pair is on until a project admin saves a
choice under **Break down work item** in the project settings, where you also set **Max suggestions per run** (3, 5, 8
or 10) and whether children inherit area and sprint.

## Tips and limits

- The tab shows on every type, but only explains itself when no pair is turned on for the current type. Azure DevOps
  can't hide a work item form tab per type.
- If a type is missing, the panel says why when it can, for example that the level is hidden in the team's backlog
  settings.
- If Azure DevOps rejects a child, the reason is shown on its row, for example a required field.
- From a board or the sidebar, refresh the board to see the new work items.
