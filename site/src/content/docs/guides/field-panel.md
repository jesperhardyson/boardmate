---
title: The field panel and templates
seoTitle: "AI field suggestions and templates for work items"
description: Run templates on the work item form, compare the suggestion with the field, and write your own templates.
order: 2
---

The **Boardmate** panel on the work item form lists the templates that apply to the work item's type, such as
**Write description**, **Write acceptance criteria**, **Write repro steps** and **Write summary**. You can search, star
favorites and switch between cards and a list.

![Write description on a user story, showing the current text above the suggested description](/screenshots/field-suggestion.png)

## Run a template

1. Click a template. The suggestion is labeled as AI.
2. Compare it with the **Original** tab, which shows the field's current value. Long results open in a wide side panel
   with **Current** and **Suggested** side by side.
3. Choose **Use in field**, **Run again** or **Stop**. A template that fills several fields shows one tab per field, and
   **Use all** writes them all.
4. **Save the work item.** The suggestion is only written into the form until you save.

Templates marked **Text only** don't write a field; the answer comes with **Copy** instead.

<div class="callout callout-tip">

Images in the field are kept. The suggestion shows **Image 1**, **Image 2** … where each image ends up, and warns if
one would be lost.

</div>

## Where templates come from

- **Default** templates ship with Boardmate, for example Write user story for requirements, Expected vs. actual
  result for bugs and Write test purpose for test cases. Which ones show depends on the type's category, so renamed and
  custom types work.
- **Organization** templates are written in the organization settings and apply to every project.
- **Project** templates are written under **Prompt templates** in the project settings.

In **Prompt templates** a project can open **Details** on a default or organization template, **Hide** it from the panel
or **Copy** a default template to edit its own version. Changes are saved with **Save** at the bottom of the page.

## Write your own

**+ New template**, **Edit** and **Copy** open an editor in a drawer. There you can:

- choose which work item types it applies to and which fields it fills
- insert variables
- pin up to three wiki pages, such as your Definition of Done; the suggestion then shows **Based on:** with the pages
- **Test run** it on a work item to see what is sent to the AI and the answer, without writing anything

Save with **Save template** in the drawer.

## Tips

- **Project context on** means the answer follows the project's context from the Boards hub.
- Missing a template for a field? The field doesn't exist on that type, the template doesn't apply to it, or the
  project has hidden it.
- If the panel sits low on the form, a process admin can move the **Boardmate** group under **Organization settings ›
  Process** › the work item type › **Layout**.
