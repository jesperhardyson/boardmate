# User guide – Boardmate

Boardmate helps you write and improve work items with AI, right in
Azure DevOps. All AI content is labeled, and nothing changes in Azure DevOps until
you have approved it.

## The field panel and templates (work item form)
On the work item form there is a **Boardmate** panel with the project's templates,
for example **Write description**, **Write acceptance criteria**, **Write repro steps**
and **Write summary**. You can search, star favorites and switch between
cards and a list. The **More options** menu (…) has view, sorting and **Manage templates**.

Click a template to run it. The suggestion is shown with an **AI label**, and
the **Original** tab shows the field's current value. Choose **Use in field**,
**Run again** or **Stop**. A template that fills several fields shows one tab per field,
and **Use all** writes them all at once.

The suggestion is only written into the form. **Save the work item** to keep the change.

**Where the panel sits:** if the **Boardmate** group lands low on the form, a process admin can move it: in
**Organization settings > Process**, open the process and the work item type, then on **Layout** drag the
**Boardmate** group where you want it (Customize, in inherited processes).

**Images in the field** are preserved when a template rewrites the field. The suggestion shows a badge
**Image 1**, **Image 2** … where each image ends up, and the **Original** tab shows where
the images are today. When you apply the suggestion, the field's own images are put back in
those places. If the assistant has dropped an image, it says for example "1 image will be lost
if you apply the suggestion." Then consider running it again, or add the image yourself afterwards.

- A template can build on the project's wiki pages, for example the team's Definition of Done.
  Then **Based on:** is shown with the pages below the suggestion.
- The **Project context on** badge means the answers follow the project's context
  (see [Project context](#project-context-boards-hub)).
- Templates come from three places: **Default**, **Project template** and **Organization template**.
  The project admin writes the project's templates under **Prompt templates** in
  the project settings. There a template can, for example, apply to certain work item types,
  fill several fields, pin wiki pages and be test-run before it is saved.

### The default templates
The default templates ship with Boardmate. The panel shows the ones that apply to the work item's
type, for example:
- **all types:** Write description, Write acceptance criteria, Write repro steps,
  Improve the title, Write summary, Rewrite for a non-technical reader
- **requirements** (User Story, PBI, Requirement and custom requirement types): Write user story,
  Acceptance criteria as scenarios, Suggested breakdown
- **bugs:** Expected vs. actual result, Impact and severity
- **tasks:** Clear task description, Checklist of sub-steps
- **features:** Goal and scope, Criteria for when the feature is done
- **epics:** Hypothesis and value
- **test cases:** Write test purpose (the purpose and preconditions; the steps go into **Steps**, see
  [Test steps](#test-steps-test-cases))

Which group a type belongs to is decided by the Azure DevOps type category, so renamed and custom
types work. Templates labeled **Text only** don't write any field. The answer is shown with
**Copy** instead of **Use in field**.

Under **Prompt templates** in the project settings, the project's, the organization's and
the default templates are listed (per category). Search and filter with **All**, **Default**,
**Organization** and **Project**. For a default or organization template you can:
- choose **Details** to see the instruction (for default templates also the example, the format,
  the field it writes and which of the project's types it applies to),
- choose **Hide** (and **Show** to bring it back) – a hidden template has the **Hidden** badge and doesn't appear
  in the field panel.
  The change is saved with **Save** at the bottom of the page,
- choose **Copy** (default templates) to get a version in the project that you can edit.

**+ New template**, **Edit** and **Copy** open the editor in a drawer on the right. There
you can see whether the project context is included, and you can insert variables, pin up to three
wiki pages and **Test run** the template on a work item: pick the work item with the same search as
the chat's `#` and see in which order the project context, instruction and material are sent to
the AI, and the answer. The test run writes nothing. The template is saved with **Save template** in
the drawer. **How templates work** explains templates; it is collapsed at first and remembers
whether you expanded it.

> Missing a template for a field? Then the field doesn't exist on this particular work item type,
> the template doesn't apply to the type, or the project has hidden it.

## Boardmate in menus and the sidebar
Four Boardmate items are in the **…** menu on cards on sprint and Kanban boards, on rows in backlogs and query
results, and in the **…** menu in the work item's toolbar:
- **Ask Boardmate** – chat with the selected work items as context
- **Boardmate Insights** – spec health, decisions and open questions
- **Boardmate: Break down** – suggest child work items
- **Boardmate: Test steps** – write or improve a test case's steps (see [Test steps](#test-steps-test-cases); it opens its
  own side panel)

With several work items selected, every item opens the chat with all of them (Insights and Break down work on one
work item at a time; pick one in the sidebar).

Each choice opens the **Boardmate sidebar** on the right on that tab. The header shows the work item's number (a link
to it), title, type, state, iteration and parent. Press **Esc** or the close button to close it.

- **Chat** is the same assistant as in the Boards hub, but starts from the work item. The line at the top says what it
  knows ("Context: #51, its parent #47 and 3 children"). If an approved suggestion changes the work item, refresh the
  board to see the change.
- **Insights** works as in the work item form (below). **Write suggestion** is only there when you open Insights from
  the field panel, since it runs the field's template in the form.
- **Break down** is the same as the **Break down work item** tab (below): choose the type, **Generate**, check the
  suggestions and **Create**. Extensions can't update the board, so refresh it to see the new work items.

**Several work items:** select several rows in a backlog or in query results and choose **Boardmate** › **Ask about
these 3 items**. The chat gets all of them as context (at most 20), with starters such as "Compare these 3 items" and
"Which one is the riskiest?". Insights and Break down work on one work item at a time: they're disabled, and the chips
in the info box open the sidebar on one of the work items.

The sidebar only works on work items in the current project. If you open it on a work item from another project
(for example in a query across projects), it says so and loads nothing.

## Test steps (test cases)
Boardmate writes real test steps into a test case's **Steps** field (the table in Test Plans), not into the
description. Open it from the field panel's **Write test steps** row (**Improve test steps** when the test case
already has steps; the row has the **Steps** chip and sits at the top of the list) or from **Boardmate: Test steps**
in the work item menus.

- **Write test steps** (no steps yet): the panel suggests steps based on the test case's title and description, the
  requirement it tests (its description and acceptance criteria) and the titles of the requirement's other test cases,
  so their scenarios aren't repeated. Edit a cell to change it, and uncheck a step to leave it out. **Use N steps**
  adds them to **Steps**.
- **Improve test steps** (has steps): each row is tagged **Unchanged**, **Changed** (the old text struck above the
  new), **New** or **Shared steps**. Uncheck a change to keep the original, or a new step to leave it out; **Show**
  filters the rows. **Use N changes** writes them. Shared steps and `@parameters` are always kept as they are (edit
  shared steps in their own work item).

The steps are written straight to the saved work item with your own permissions, and only if nobody changed it since
the suggestion: if they did, the panel says "The steps changed — run again" and writes nothing. **Undo** puts the
previous steps back. Save your changes in the form first: with unsaved changes the panel asks you to save before it
opens the panel. From the field panel the form reloads after a write; from a board or the menu, reload the work item
to see the steps. If the steps use a format Boardmate can't read, nothing is suggested or written.

A test case's **Description** keeps the purpose of the test: the default template **Write test purpose** writes the
purpose and preconditions, never the steps. Test steps only work on work item types that have the Steps field
(test cases); elsewhere the panel says "Test steps are for test cases."

## Insights (work item form)
In the field panel, **Insights** is at the top of the **More options** menu (…). The number shows how
many things need attention.

Clicking it opens the **Boardmate sidebar** on the **Insights** tab (the same sidebar as the Boardmate menu item opens,
with the tabs Chat, Insights and Break down).

**Insights** shows:
- **spec health** (0–100) and the checks, where **Write suggestion** opens the field's template
- **decisions** and **open questions** from the comments, with a link to the source; **Ask the assistant** takes an
  open question to the chat
- the project's own reviews under **Custom checks**

The rule checks show immediately. While the AI analysis is running, the rest shows as gray placeholders. The analysis is saved
for everyone in the organization until the work item changes, so the same revision shows the same result (with
when it was made, "Analyzed …"), and **Analyze again** runs it again. The analysis only runs when the Insights tab opens.

**Chat** is the same assistant as in the Boards hub, but starts from the work item (the line at the top shows its
parent and how many children it has). The starter suggestions are about the work item, for example "Break down into
tasks" and "Which children aren't done?". The input box at the bottom of the Insights tab asks the chat: the tab
switches to Chat. The suggestion cards work as in the hub, and nothing is written without your approval. If an
approved suggestion changes the work item, the form reloads; if the form has unsaved changes, the sidebar asks you to
copy them and reload yourself. The Insights tab then also says that the analysis needs to run again. The chat is kept
per work item until the browser tab is closed.

The project admin can turn off Insights, choose checks and choose work item types
under the **Insights** panel in the project settings.

## Break down work item (work item form)
The **Break down work item** tab suggests children for the work item, for example tasks
under a user story or test cases for a requirement.

1. Choose **Type to generate** and optionally write a **Focus**, for example
   "focus on error handling".
2. Click **Generate**. The suggestions are shown as a list. Click a title to
   change it, and check the suggestions you want.
3. Click **Create** and confirm. The children are created under the work item (test cases are linked
   as Tests / Tested By) and get the parent's area and iteration (unless the project has
   turned that off).

The suggestions adapt to the type: tasks become concrete work steps, requirements describe
value for the user, and test cases get test steps: click **N steps ▾** on a suggestion to see them. The steps go into
each test case's **Steps** field and its description gets the purpose of the test (and preconditions). If Azure DevOps rejects a child, for example because the type has a
required field, the reason is shown on the row ("The field … is required for the type").

The work item must be saved first. The tab shows on all work item types, but only shows an
explanation when no types are turned on for the current type. Every type pair is on until the
project admin saves a choice under the **Break down work item** panel in the project settings, one
card per parent type. The pairs come from the backlog levels in the project's default team
(Epic → Feature → User Story → Task, and test cases under the lowest portfolio level and the requirement level).
If a type is missing, the panel says why when it can, for example that the level is hidden in the team's
backlog settings or that bugs are managed as tasks. Changes in the team's
settings show up in the panel within a few minutes. This is also where you choose
**Max suggestions per run** (3, 5, 8 or 10) and whether the children should **inherit area and
sprint from the parent** (off: the project's root area and root iteration).

## Project settings
**Who can change settings:** the settings pages are for project and organization administrators, but Boardmate does not
enforce that. Project settings, the organization's scope, project context, hidden templates and the organization and
project prompt templates are stored in shared extension data that any user of the extension can write. Anyone with the
extension could change them through Azure DevOps' REST API, and the change takes effect for everyone without a
confirmation. Only changes to the AI connection are confirmed by each user. None of these settings can set an
address, a key or a permission. See the threat model in `docs/security/threat-model.md`.

The project's settings are one page: **Activation** at the top and five panels that expand
with a click – **Insights**, **Break down work item**, **Sources**,
**Prompt templates** and **Fields and roles**. Each panel shows a summary even when
it is collapsed. Changes are saved together with **Save** at the bottom (it shows how many
changes are unsaved, and **Undo** discards them). If part of it can't be saved, the
line says which; the rest is saved. If Boardmate is turned off for the project, the panels are
gray: the settings are saved but not used until it is turned on again.

Under **Fields and roles**, a table shows which field is the description,
acceptance criteria, repro steps, priority and size for each type. Click a cell to
choose a different field or **None**; **Reset** brings back the suggestions for the type.

## Organization settings
The organization's administrators find Boardmate under Organization settings (Collection settings on Server).
The page looks like the project's:
- A **setup checklist** at the top shows the setup steps until the first two are done: choose how people reach AI, and
  choose which projects use Boardmate. A third step, **Environment check**, shows what the Environment card found.
- **Environment:** says where the page runs, "Azure DevOps Services · organization *name*" or "Azure DevOps Server ·
  collection *name*", and checks three things, each shown as available, **Missing** or **Couldn't be checked**, with
  one sentence:
  - **Organization reachable** (**Collection reachable** on Server): Boardmate can read from Azure DevOps. If this
    fails, the other two aren't checked.
  - **Search:** code search needs the Search extension. Wiki and work item search fall back to simpler searches without
    it. On Server, ask your administrator to install the Search extension for the collection.
  - **Analytics:** sprint history and flow questions in the chat need it. On Server, the Analytics extension must be
    installed, and the server must support the OData version Boardmate uses (a 410 answer means it doesn't).
  **Couldn't be checked** is not the same as missing: you may lack permission, or the request failed. The check reads
  only, saves nothing, and runs again each time the page opens.
- **AI connection:** a shared key for everyone, or personal keys, see
  [Set up the AI connection](#set-up-the-ai-connection).
- **Which projects:** **Projects decide**, **All projects** or **Selected projects**. For selected
  projects there is a search box, **Select all** and **Clear all** (for the projects shown), and next to each
  project a short line about what it has turned on. The change is saved with **Save** at the bottom.
- **Project overview:** a table of what each project has turned on: whether it is activated (by the organization
  or by the project), Insights, Break down, sources and templates. The project name opens the project's settings in
  a new tab. The table changes nothing.
- **Organization prompt templates:** the same list as in the project, with the organization's templates and
  the default templates. **Copy** turns a default template into an organization template. The editor opens in the same
  drawer as in the project. Wiki pages are pinned per project, so the organization's templates have none. **Test run** first picks
  a project and then a work item in it, and runs with the project's context. The line "hidden in N projects"
  says how many projects have hidden the template.

### Set up the AI connection
Boardmate has no server of its own. The AI features (the field panel, the chat, Break down, test steps and the AI
checks in Insights) call an AI service straight from your browser, with a key. Until a key is available, an AI feature
shows a form where you can add your own; everything else keeps working.

An administrator chooses between two ways in Organization settings → Boardmate → **AI connection**:

- **Personal keys:** each person adds their own key the first time they use an AI feature (**Your AI key**). The key is
  stored in Azure DevOps under that person's account and only they can read it. Nothing to set up for the
  organization. Providers: OpenRouter, OpenAI, Azure OpenAI or an OpenAI-compatible service.
- **Shared key:** one key for everyone, saved once by the administrator. Providers: OpenRouter or OpenAI, at their fixed
  addresses, or an OpenAI-compatible server of your own (https address, or http to localhost; the key is optional, and
  the server must allow Boardmate's origin through CORS). **Everyone who can use Boardmate here can read this key** with the browser's developer tools, and can
  replace it. Use a key made only for Boardmate, and set a spending limit at the provider.

Before saving, select **Test connection** to try what is in the form without saving it. It sends a small request to the
address in the form (a model-list or key lookup, or a short test message if the server has no model list), using the key
in the field, or the saved key if the field is blank and the address is unchanged. It says whether the AI service
answered, or why not (key refused, nothing at the address, no answer in time). If you changed the address, enter the key
again first. For an own
(OpenAI-compatible) server, a result that says the browser couldn't reach it often means the server doesn't allow this
page's origin: add the origin shown in the message to the server's CORS settings. For a local address the browser's
private network access may also block the call; Chrome can ask you to allow access to local network devices.

For either, choose the **provider**, enter the **model** (the recommended model is filled in, for example
`openai/gpt-4.1-mini` for OpenRouter and `gpt-4.1-mini` for OpenAI) and the **API key**, and select **Save**. For Azure
OpenAI and OpenAI-compatible services you also enter the **address** (https, for example
`https://<resource>.openai.azure.com/openai/v1` for Azure OpenAI, where the model is your deployment name). The key
field is cleared after saving, and a saved key is never shown again; leave it blank to keep the saved key, but only
for the same address: for a new address, enter the key again. **Remove key** (**Remove setting** when no key is saved)
removes the whole saved setting; also revoke the key at the provider.

- Once the organization has saved a shared key, it is the one used: a personal key is ignored, and the AI features
  don't offer **Change key**. Without a shared key, each person uses their own. Under each AI feature a line says where
  content goes, for example "Content is sent to OpenRouter with the organization's shared key." With a personal key,
  **Change key** replaces it.
- **Confirming the shared key:** the first time you use the shared key, and whenever the provider, model, address or key
  changes, Boardmate shows **Confirm the AI setting** (or **The AI setting has changed**) with what changed. Nothing is
  sent until you choose **Use this setting and send**. **Don't send** sends nothing. Boardmate can't show who changed
  the setting, so ask your administrator if you didn't expect it.
- The AI service must accept calls from the browser and support streaming and tool calls. You pay your provider for
  what the model uses.

## The hub (Boards > Boardmate)
On the left there is a menu with **Chat**, **Project context** and **Help**, and a **Send feedback** link.
At the bottom there are links to the project's **Prompt templates** and **Settings** (↗: they open in a new tab, so the chat stays).
The menu can be collapsed to icons only, and the state is saved in your browser. In a
narrow window, the menu is behind the **Menu** button.

**Help** shows what Boardmate can do, ordered by where it lives in Azure DevOps: in the hub, on a work item, and on
boards and backlogs. Search filters the page as you type. The side column links to common issues and the
documentation, and shows your version and the changelog.

## Chat (Boards hub)
In the chat you can ask about the project in plain words, and the assistant looks up
the answer for you. Examples:
- "Summarize #123" or "Which work items are related to #45?"
- "What's left in the sprint?" or "Which bugs are assigned to me?"
- "What was the last thing that changed in #123?" or "What has happened to my work items
  in the last week?" (the assistant reads the work items' history: who changed what
  and when, with old and new value, and for long fields such as acceptance criteria,
  which lines were added or removed)
- "How do I set up a branch policy?" (the answer builds on the documentation, see
  [Sources](#sources-in-answers))

An empty conversation shows a welcome with the project's name and four starter cards. A click on a card
puts its question in the input, so you can adjust it before you send it.
After an answer, two or three **suggested follow-up questions** often appear as buttons below
the answer, for example "Show the blocked work items" after a sprint summary.
The assistant picks them based on the answer and the conversation. A click sends the suggestion as
a regular question, and nothing changes unless you approve a suggestion card. The buttons
are not shown while a suggestion card or a plan is waiting for you, and not after an error.
They replace the earlier fixed follow-ups "Break down #id" and "What's missing in #id?".

When the assistant lists work items (a search, a saved query or related
work items) they are shown as a **list card**: one row per work item with state, #id, title and
type, and clicking the row opens the work item. Below the card the assistant writes only a
short comment, not the list a second time.

- **`#` in the input** opens a list of work items: first the ones mentioned in
  the conversation, then search results in the project. Choose with the arrow keys and Enter, or
  click. Escape closes the list. While searching it says "Searching work items…",
  and "No matches" if nothing matched.
- **`@` in the input** opens a list of people: **@me** (yourself) first,
  then the project's people ("Searching people…" while searching).
- Selected work items and people are shown as chips under **Referencing**, and × removes
  them from the text.

### Suggestions you approve
The assistant can suggest changes, but **does nothing until you approve**.
Each suggestion is shown as a card with **Approve** and **Cancel**, and you can edit
the card before you approve. The assistant can suggest to:
- **change fields**, for example title, description, state, priority, tags or
  who the work item is assigned to ("Change <field> on #id", with current and new value)
- **create work items**, even several at once and under a parent ("Suggest tasks
  for #120")
- **create sprints and areas**
- **move work items** to a different sprint or area, including a work item
  with all its children
- **link work items** as parent, child or related, or remove a
  link
- **comment on a work item**, for example "Ask Anna in #120 whether the design is final". If you
  mention someone, the assistant looks the person up first, and Azure DevOps notifies them when the
  comment is posted. The card shows the comment with the mentioned names highlighted. An @name the assistant
  can't match to exactly one person isn't posted as a fake mention: it asks you, or writes the name without @.
- **link a work item to a pull request, commit, branch or build** in the project, for example
  "Link #120 to PR 34" or "Link #120 to the branch feature/login in the web repo", or remove such a link.
  The assistant checks that the pull request, commit, branch or build exists in the project and that the
  link isn't already there.
- **add test cases to a test suite** or **create a test suite**, for example "Add #301 and #302 to the
  Sprint 14 suite" (see *Test plans* below)
- **write a wiki page**: a new page, a new version of a page, or a section added at the end, for example "Write
  release notes for Sprint 12 in the wiki" or "Add today's decision to the Decisions page" (see *Wiki pages* below)

Every suggestion card **stays in the conversation** under the answer it came with, looking as it did when you saw it.
When you decide, the buttons give way to a status line:
- **Applied** with the time and links to what was created or changed
- **Discarded** (the card is dimmed)
- **Replaced by a newer suggestion** when a later answer suggests the same kind of change for the same thing (or a new
  plan); the old card can no longer be applied
- **Partly applied** when some rows or steps failed (a plan keeps its status per step)
- **May have been applied** when a write may have gone through; check in Azure DevOps before you ask again

The newest 30 cards in a conversation stay whole; older ones shrink to one line with their kind and status.
The cards and their status are kept when you reload the page in the same tab (like the conversation, they live only in
the tab). A suggestion you hadn't decided on comes back as **Not applied — suggestion expired**, without buttons: it is
never applied after a reload, so ask again if you still want it. They are shown both in the Boards hub's chat and in the
sidebar.

Suggestions for description, acceptance criteria and repro steps are shown formatted in the card,
exactly as they will be written: paragraphs, bulleted lists, numbered lists and bold. The same applies to
description and acceptance criteria when the assistant suggests new work items, and the children's
description in **Break down work item**, where the suggestion is also shown formatted. Title and
other text fields are written as plain text.

If the assistant rewrites a description with images, the card shows the **Image 1** badge where
the image ends up, and the images are put back when you approve. If an image is lost,
the card says how many. If the warning only appears when you click **Approve**, you have to
click **Approve anyway** to write.

### Plans in the chat
Larger changes in several steps are collected in a **plan**, for example "Move all user
stories that aren't done to Sprint 8" or "Create Sprint 9 and move the
open bugs there". At the top it says what the plan does, for example "1 sprint created", "28 work items
moved" and "Nothing is deleted". The steps are shown numbered in order. A step that builds
on an earlier step says so in plain words, for example "Sprint 9 (created in step 1)".
With **Include in plan** you remove a step. Steps that build on it are removed with it.
In a move step you see where the work items are moved from and to, and how many there are of each
type. Under **Show work items** you can uncheck individual work items; tasks are shown indented
under their story.

Click **Run plan** to approve the whole plan at once. If the plan changes more than ten
work items, you confirm once more. During the run each step shows its status, and
move steps show how far they have come. Don't close the tab in the meantime. **Cancel the rest**
stops after what is running. Afterwards the heading summarizes what happened, for example
"Sprint 9 created, 27 of 28 work items moved". Work items that couldn't be changed are shown
with the reason and can be run again with **Retry failed**. **Reject** discards
the plan without changing anything.

**Sprint end and cleanup.** More examples that become a plan:
- **"Close sprint 11"** moves everything that isn't done in sprint 11 to the sprint
  after it. Nothing is closed. If you also want to close what is resolved, say so,
  for example "Close sprint 11 and close what's done". Then each work item gets
  its type's closed state. If there is no next sprint, the assistant asks whether a new one
  should be created.
- **"Tag everything not touched in 60 days with 'stale'"** tags work items that
  haven't changed in 60 days. Work items that are already done are not included.
- **"Move all stories without a sprint to the next sprint"** moves stories that
  are on the team's backlog without a sprint.

You can also just ask, for example **"Which tasks have no parent?"** or
"Which bugs have no assignee?". A plan changes at most 100 work items. If there are more,
the assistant asks you to narrow the selection.

### Sources in answers
The assistant can answer based on documentation:
- **the project wiki** (including published code wikis)
- **Markdown files (`.md`) in the project's repos**

Answers based on documentation get **source chips**, small links below the answer
(**Sources**) that open the page the answer is based on. The assistant only reads what you
yourself have access to.

A project administrator chooses the sources under the **Sources** panel in
the project settings. It also shows what is in the project (wikis with number of pages,
repos with number of `.md` files). The wiki is on by default. The **Azure DevOps help** source (Microsoft's
documentation) is shown as **Unavailable**: it isn't built into this version.
Repo documentation is off by default, because documentation in repos sometimes
contains sensitive information.

### Code and pull requests
If the project has turned it on, the assistant can read code and pull requests, for
example:
- "Which pull requests are waiting for my review?" (also those waiting for your team)
- "Which PRs belong to #4120?"
- "Summarize PR 812" and "What changed in ReportExporter.cs?" (the latter requires
  that the project allows the assistant to read the changes)
- "Where in the code is the PDF created?" and "Show the file ReportExporter.cs"

The answers are shown as cards with links to Azure DevOps. The assistant only sees what you
yourself have access to, only in the repos the project has chosen, and **never changes anything in
the code or in pull requests**. Values that look like passwords and keys are hidden.

A project administrator turns on the feature under the **Sources** panel,
section **Code and pull requests**. That is also where the repos are chosen,
and whether the assistant may read the changes in a PR.

### Sprint capacity
Ask "Are we overbooked this sprint?" or "Who has room in Sprint 14?". The assistant reads the team's capacity
for the sprint (hours per day per person and activity, personal and team days off) and compares it with the remaining
work assigned to each person. Capacity counts the working days left in the sprint. It uses the project's default
team and the remaining work field of the sprint's work items; nothing is changed.

### Test plans
Ask about the project's test plans, for example "Which test plans do we have?", "Show the suites in the Release 2
plan" or "Which test cases are in the Sprint 14 suite?". The assistant can also suggest adding existing test
cases to a static or requirement-based suite, or creating a new static suite under another one. Only work items in
the project's test case category can be added, and the card shows them before anything is written. Boardmate needs
the permission to read and write test plans (the extension asks for it when it is installed or updated).

### Builds and pipelines
If the project has turned on **Code and pull requests**, the assistant can also read the project's builds:
"Why is the last build red?", "Show the failed builds on main", "Which tests failed in build 20261028.3?" or
"Show the log of the failing step". It reads the failed stages, jobs and tasks, the failed tests and only the end
of a failed task's log. Values that look like passwords and keys are hidden. The assistant can't start, retry or
change pipelines.

### Sprint history and flow (Analytics)
Ask "What was our velocity over the last six sprints?", "Show the burndown for the current sprint" or "What are our
cycle and lead times for bugs over the last 90 days?". The assistant reads Azure DevOps Analytics:
- **velocity**: completed work items and points (story points, effort or size, whichever your process uses) per
  finished sprint, for the default team or a team you name
- **burndown**: remaining work, remaining points and open work items per day in a sprint, with an ideal line
- **flow**: cycle time and lead time (median and 85th percentile), throughput per week and the oldest work items in
  progress

The numbers come as a short table and a small chart below the answer (**Show as a table** shows the chart's numbers).
If Analytics is turned off for the project, or you lack the **View analytics** permission, the assistant says so and
never shows zeros instead. Boardmate needs the permission to read Analytics (the extension asks for it when it is
installed or updated).

### Wiki pages
The assistant can draft a page in one of the project's wikis (the project wiki or a code wiki): a **new page**, a
**new version** of an existing page, or a section **added at the end**. The card shows the new page, or the changes
line by line, before anything is written. When you approve, the page is saved with your account. If someone changed
the page after the assistant read it, nothing is written and the card says "The page changed — run again"; a new page
is never written over an existing one. Raw HTML and images in the assistant's text are left out. Boardmate needs the
permission to write wiki pages (the extension asks for it when it is installed or updated), and the wiki must be one
of the project's sources.

### Questions from the assistant
When your request can go several ways and the choice changes what the assistant does, it may ask **one to three short
questions** in a card instead of guessing (only in the Boards hub). It never asks about things it can look up, such as
sprints, work item types, people or fields. Each question shows **Question 1 of 3** with a progress bar, and its options
as cards to pick (one, or several where it says so). **Other** lets you write your own answer, **Skip** lets the
assistant decide, **Back** returns to the previous question, and **Send answers** sends them as your next message.
**Cancel questions** stops at any time and sends nothing. With the card focused, <kbd>1</kbd>–<kbd>5</kbd> pick an
option, <kbd>Enter</kbd> goes on and <kbd>Esc</kbd> cancels. You can also just answer in your own words in the input;
the card then says **Answered in the chat**. Answered cards stay in the conversation with your answers.

### Your earlier messages
Press <kbd>↑</kbd> in an empty input (or with the cursor at the very start) to bring back your earlier messages, newest
first; <kbd>↓</kbd> goes forward and back to what you were writing. Boardmate keeps the last 50 per project in the tab
only. While the <kbd>#</kbd> or <kbd>@</kbd> list is open, the arrow keys move in the list as before.

### More you can ask
- **Pull request comments** (when code is turned on): "What's still open in the review of PR 812?" shows the comment
  threads with file and line, status and the latest replies.
- **Commits** (when code is turned on): "Which commits mention login since October 1?" or "What did Anna commit last
  week?" searches the project's enabled repos.
- **Attachments**: "Read the log attached to #4120" reads a text attachment (log, txt, md, csv, json, xml, yaml) up to
  256 KB; for logs the end is shown. Values that look like passwords and keys are hidden.
- **A work item as it was**: "What did #4120 look like on October 1?"
- **My recent work items**: "Show the work items I changed recently" or "...I looked at recently" (Azure DevOps'
  *My activity*; if it can't be read, the ones you changed).

### When the AI service doesn't respond
If the AI service is down, overloaded or misconfigured, the chat says what happened and what you can do:
- **Try again** sends the same question once more. If the service is overloaded, the button shows how many
  seconds are left before you can try.
- If the conversation got too long for the model, the chat suggests a **new conversation**.
- If the error is caused by the settings (key or model), whoever set the key needs to fix it: you, with **Change
  key**, or the administrator for the shared key. Then there is no Try again button.
- If there is no AI connection yet, the chat shows the form for your own key (see
  [Set up the AI connection](#set-up-the-ai-connection)).
- An answer that had started but was cut off is labeled "The answer was interrupted."

### Save as test question
The team measures how well the assistant picks the right tool with a set of test questions. You can contribute your
own wording:
- Hover over (or tab to) one of your own messages and choose the **Save as
  test question** icon. It turns into a check mark when the question is saved. Along with the question, the tool the assistant used
  first in the answer is saved, plus your previous question and its answer (truncated).
- The question is only saved in your browser, per project (at most 200). Nothing is sent anywhere. If an answer
  fails or is interrupted, the question can't be saved.
- **Test questions (n)** in the chat's toolbar opens the list. There you can edit or delete questions, choose
  the right tool if the assistant chose wrong, and choose whether the previous question and answer should be included (follow-up questions
  are marked with a warning). Work item numbers and names after @ are automatically replaced with `#1` and `@person`, and you
  can undo that per question. The replacement is a help, not a guarantee: read through the text.
- **Download (JSON)** saves the file on your computer. Give it to whoever maintains the eval. The list is only cleared if
  you choose **Clear list**.

## Project context (Boards hub)
A tab where your team can write down conventions, domain terms and other
background information. The text is automatically shared with the chat and the field panel for
this project, so that the answers become more accurate. Visible to everyone with
project access.

## Send feedback
Found a bug or have an idea? Choose **Send feedback** in the Boards hub's menu, in the Boardmate sidebar's header or
in the field panel's **More actions** (…) menu. It opens a new issue on GitHub in a new tab, with technical details
filled in: where you opened it (hub, sidebar or field panel), the extension version and whether an error was showing on
that page (never the message itself). Nothing is sent until you submit the issue on GitHub, and you can edit or remove anything first.
The issue is public, so don't paste confidential work item content. You need a GitHub account to submit it.

## Where your data lives
- Boardmate has no server. It runs in your browser, inside Azure DevOps, and Hardyson receives no content, usage data
  or telemetry.
- Your work items, wiki pages and code are read with your own Azure DevOps sign-in and used to answer you. They are
  not stored by Boardmate, except the Insights report: the latest report per analyzed work item (check results and short
  texts from the work item and its comments, such as decisions and open questions) is stored in the organization's
  extension data and is readable by everyone who uses the extension, including people without access to that project.
- AI requests go from your browser straight to the AI provider of your personal key or of the organization's shared key,
  so where they are processed depends on that provider and its region, under your agreement with it.
- Settings (the AI connection, project settings, field mapping and prompt templates) are stored in Azure DevOps'
  extension data. The chat lives in the browser tab and is gone when you close it. Test questions you save yourself
  stay in your browser.

## Important about AI content
AI can be wrong. All AI-generated content is labeled, and **you are responsible for
verifying that the information is correct** before you use it. Nothing changes in Azure
DevOps automatically – you always approve first.
