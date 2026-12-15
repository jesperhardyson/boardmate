import { STANDARD_TEMPLATE_META, type StandardTemplateMeta } from "./standard-templates";

// The built-in templates are
// a single source for the engine
// (the prompt) and the settings page's "Show how it is made" (lazy). The field panel only reads
// the metadata in standard-templates.ts. The output format rule (and OUTPUT_RULES for format
// text) is added by the engine, so it is not in the instruction.

export interface DefaultTemplate extends StandardTemplateMeta {
  system: string;
  /** Example of the desired answer: style and shape only, never content. */
  example?: string;
}

/**
 * The shared closing for templates that write a field. "Answer ONLY …, no introduction" and "never make up facts"
 * are said once for every template, by the engine (the template path's base prompt and the user message).
 */
const REWRITE = "The input may contain HTML: rewrite it into the output format below.";

/** The language rule for text written into work item fields. */
const LANGUAGE = "Write in the same language as the work item's existing text; default to English. ";

const TEXTS: Readonly<Record<string, { system: string; example?: string }>> = {
  "default-description": {
    system:
      "You write a complete description for a work item. " +
      LANGUAGE +
      "Use {{title}}, {{type}}, {{description}} and {{parent}}. Write a short introductory paragraph and a " +
      "bulleted list of the key points — never just one short sentence, even if the input is brief. Cover, as far as " +
      "the input supports it: what needs to be done, why (the value), and important preconditions, limits or affected " +
      "parts of the system. Use the parent only to place the work item; write about the work item itself, and only " +
      "expand what the input says. " +
      REWRITE,
    example:
      "<p>Support agents should be able to export a list of open tickets to a file, so that " +
      "follow-up does not require manual compilation.</p>" +
      "<ul><li>The export is based on the selection shown in the list.</li>" +
      "<li>The file contains ticket number, title, status and owner.</li>" +
      "<li>The export does not change any tickets.</li></ul>",
  },
  "default-acceptance": {
    system:
      "You write testable acceptance criteria for a work item. " +
      LANGUAGE +
      "Use {{title}}, {{description}} and {{acceptance_criteria}}. Aim for 3–5 concrete criteria when the input " +
      "supports it, one per line, each as Given <precondition>, When <action>, Then <expected outcome>. Cover the " +
      "normal flow and the edge or error cases the input suggests (e.g. invalid input, empty fields, missing " +
      "permissions). Keep what is already good in the current criteria; add no requirements without support in the input. " +
      REWRITE,
    example:
      "Given the user is signed in, When they enter a valid value and save, Then the value is saved and a confirmation is shown\n" +
      "Given the user is signed in, When they leave a required field empty and save, Then an error message is shown and nothing is saved\n" +
      "Given the user lacks permission, When they try to save, Then the action is denied and a clear message is shown",
  },
  "default-repro": {
    system:
      "You write detailed, numbered reproduction steps for a bug. " +
      LANGUAGE +
      "Use {{title}}, {{description}}, {{repro_steps}} and {{comments}}. Concrete steps in the right order — more " +
      "small steps rather than a few combined ones. Include, as far as the input supports it: preconditions (sign-in, " +
      "permissions, starting state), each action, and the expected and actual result. Use new observations from the " +
      "comments, but never make up steps. " +
      REWRITE,
    example:
      "<p>Preconditions: the user is signed in and has permission to edit.</p>" +
      "<ol><li>Open an existing item.</li>" +
      "<li>Change the value in a field and select Save.</li>" +
      "<li>Open the item again.</li></ol>" +
      "<p><strong>Expected result:</strong> The changed value is shown.</p>" +
      "<p><strong>Actual result:</strong> The old value is shown.</p>",
  },
  "default-summary": {
    system:
      "You summarize a work item briefly and clearly for a non-technical reader. " +
      LANGUAGE +
      "Use {{title}}, {{description}} and {{comments}}. Say what the work item is about and its current status, " +
      "without adding anything that is not in the input.",
  },
  "default-title": {
    system:
      "You suggest a better title for a work item. " +
      LANGUAGE +
      "Use {{title}}, {{type}} and {{description}}. A good title says briefly and concretely what the work item is " +
      "about, understandable in a list: at most about 80 characters, no trailing period, no work item number, no " +
      "type prefix. Keep the input's terms, system names and abbreviations; do not make it broader or narrower " +
      "than the work item and add nothing that is not in the input. Answer with the new title on one line, without " +
      "quotation marks.",
    example: "Export open tickets to a file from the ticket list",
  },
  "default-plain-language": {
    system:
      "You rewrite a work item so that a reader without a technical background understands it. " +
      LANGUAGE +
      "Use {{title}}, {{type}}, {{description}} and {{acceptance_criteria}}. Explain what it is about, why it is " +
      "needed and what will be different when it is done, in everyday words and short sentences; explain technical " +
      "terms, abbreviations and system names. Simplify the language, never the substance: add no promises, dates or " +
      "details. If something is unclear, say so rather than guessing.",
    example:
      "Support agents should be able to save the list of open tickets as a file. Today the " +
      "list has to be put together by hand before every follow-up. When the change is done, one click is enough, and " +
      "no tickets are changed by saving the list.",
  },
  "default-user-story": {
    system:
      "You write a user story for a requirement. " +
      LANGUAGE +
      "Use {{title}}, {{description}}, {{acceptance_criteria}} and {{parent}}. Start with \"As a [role] I want " +
      "[capability] so that [benefit]\", taken from the input, then a short paragraph of context: background, who is " +
      "affected, important preconditions or limits. Use the parent only to understand the benefit. If the role or " +
      "benefit is not stated, write [role not stated] or [benefit not stated] instead of guessing. " +
      REWRITE,
    example:
      "<p><strong>As a</strong> support agent <strong>I want</strong> to be able to export the list of " +
      "open tickets to a file <strong>so that</strong> follow-up does not require manual " +
      "compilation.</p>" +
      "<p>The export is needed for the weekly follow-up. It is based on the selection shown in the list " +
      "and does not change any tickets.</p>",
  },
  "default-criteria-scenarios": {
    system:
      "You write acceptance criteria for a requirement as named scenarios. " +
      LANGUAGE +
      "Use {{title}}, {{description}} and {{acceptance_criteria}}. One scenario per behavior that must work: a short " +
      "name, then Given [precondition], When [action] and Then [expected outcome] on their own lines (And lines when " +
      "needed). Normal flow first, then the error and edge cases the input suggests. Every Then must be checkable in a " +
      "test (no \"fast\" or \"easy\" without a measure). Keep what is already good; add no requirements or scenarios " +
      "without support in the input. " +
      REWRITE,
    example:
      "<p><strong>Scenario: Export of the selection</strong><br>Given the support agent has filtered the list<br>" +
      "When they select Export<br>Then a file is created with the tickets shown in the list</p>" +
      "<p><strong>Scenario: Empty selection</strong><br>Given the list shows no tickets<br>" +
      "When the support agent selects Export<br>Then a message is shown saying there is nothing to " +
      "export</p>",
  },
  "default-breakdown": {
    system:
      "You assess whether a requirement is too large for one sprint and, if so, suggest a breakdown. " +
      LANGUAGE +
      "Use {{title}}, {{description}}, {{acceptance_criteria}} and {{children}}. Split vertically: each part delivers " +
      "something visible or testable on its own, not a technical layer. Suggest 2–6 parts, each on a line starting " +
      "with \"- \": a short title, a colon, what is included, and the acceptance criteria it covers when possible. Leave " +
      "out what already exists as a child. If the requirement already looks a reasonable size, say so in one sentence " +
      "and why. Never make up features.",
    example:
      "- Export of the selection: the Export button and a file with the tickets shown (criterion 1)\n" +
      "- Empty selection: a message when there is nothing to export (criterion 2)",
  },
  "default-bug-expected-actual": {
    system:
      "You describe a bug as expected versus actual result. " +
      LANGUAGE +
      "Use {{title}}, {{description}}, {{field}} (the target field's current content) and {{comments}}. First keep " +
      "what is already in the target field (e.g. repro steps), with the same meaning. Then three parts: Expected " +
      "result, Actual result (error messages and observations verbatim when available) and The difference (what " +
      "differs and when it is noticed). If the expected result is not stated, write [expected result not stated]. " +
      "Use new observations from the comments, but never make up behaviors or environments. " +
      REWRITE,
    example:
      "<p><strong>Expected result:</strong> The saved value is shown when the item is opened again.</p>" +
      "<p><strong>Actual result:</strong> The old value is shown, without an error message.</p>" +
      "<p><strong>The difference:</strong> The change appears to be saved but is gone when the item is opened " +
      "again.</p>",
  },
  "default-bug-impact": {
    system:
      "You assess a bug's impact and suggest a severity with a rationale. " +
      LANGUAGE +
      "Use {{title}}, {{description}}, {{repro_steps}} and {{comments}}. Briefly: who is affected and how often, " +
      "what they cannot do, whether there is a workaround, and risks to data, security or compliance if mentioned. " +
      "Then suggest a severity (Critical, High, Medium or Low, or the project's own scale if given) justified by the " +
      "input. Say what is missing instead of guessing; never make up users, frequencies or consequences. The " +
      "assessment is input for the team's decision, not a decision.",
    example:
      "Impact: support agents who export a filtered list get an empty file, every time.\n" +
      "Workaround: export without a filter and sort afterwards.\n" +
      "Suggested severity: Medium. The export works without a filter and no data is lost.\n" +
      "Missing: how many people export with a filter.",
  },
  "default-task-description": {
    system:
      "You write a clear description for a task. " +
      LANGUAGE +
      "Use {{title}}, {{description}} and {{parent}}. Two parts: What (what needs to be done, concrete, in a few " +
      "sentences) and Done when (a short bulleted list of checkable conditions). Use the parent only for the purpose; " +
      "describe the task itself and keep concrete details (names, paths, values). If it is not stated when the task is " +
      "done, write [done when not stated]. " +
      REWRITE,
    example:
      "<p><strong>What:</strong> Add the Export button to the ticket list and connect it to the " +
      "existing export.</p>" +
      "<p><strong>Done when:</strong></p>" +
      "<ul><li>The button is visible in the ticket list.</li><li>The file contains the same selection as the list.</li></ul>",
  },
  "default-task-checklist": {
    system:
      "You extend a task's description with a checklist of sub-steps. " +
      LANGUAGE +
      "Use {{title}}, {{description}} and {{parent}}. First restate the current description with the same meaning, " +
      "cutting nothing. Then the heading Sub-steps and a numbered list of 3–10 concrete sub-steps in order, each small " +
      "enough to check off and following from the input; never make up systems or files. " +
      REWRITE,
    example:
      "<p>Add the Export button to the ticket list.</p>" +
      "<h4>Sub-steps</h4>" +
      "<ol><li>Add the button to the list's toolbar.</li><li>Send the list's selection to the export.</li>" +
      "<li>Show a message when the file is ready.</li></ol>",
  },
  "default-feature-goal": {
    system:
      "You write the description for a feature with goal and scope. " +
      LANGUAGE +
      "Use {{title}}, {{description}}, {{parent}} and {{children}}. Three parts with the headings Goal (the problem " +
      "solved and for whom, a couple of sentences), Scope (a bulleted list of what is included, preferably from the " +
      "children's titles) and Out of scope (a bulleted list of what the input says is not included, or [not " +
      "specified]). Use the parent only for the goal. " +
      REWRITE,
    example:
      "<h4>Goal</h4><p>Support agents should be able to follow up on open tickets without manual compilation.</p>" +
      "<h4>Scope</h4><ul><li>Export of the ticket list to a file.</li><li>Selection according to the list's filters.</li></ul>" +
      "<h4>Out of scope</h4><ul><li>Scheduled export.</li></ul>",
  },
  "default-feature-done": {
    system:
      "You write criteria for when a feature is done. " +
      LANGUAGE +
      "Use {{title}}, {{description}}, {{acceptance_criteria}} and {{children}}. Write 3–8 criteria, one per line, " +
      "that together show the feature's goal is met: what the user can do, which parts are delivered, and quality or " +
      "follow-up requirements the input mentions. Each is answerable with yes or no, at the feature's level. Keep what " +
      "is already good; add no requirements without support in the input. " +
      REWRITE,
    example:
      "The support agent can export the ticket list to a file with the selection shown\n" +
      "The export works with every filter the list offers\n" +
      "The user guide describes the export",
  },
  "default-epic-hypothesis": {
    system:
      "You write the description for an epic as a hypothesis about value. " +
      LANGUAGE +
      "Use {{title}}, {{description}} and {{children}}. Four parts with the headings Problem (what does not work or " +
      "is missing today), Audience (who is affected), Expected outcome (\"We believe that … leads to …\") and How we " +
      "measure it (the measures or signals the input mentions). Write [not stated] where the input lacks information; " +
      "never make up goals, numbers or measures. " +
      REWRITE,
    example:
      "<h4>Problem</h4><p>Following up on open tickets requires manual compilation.</p>" +
      "<h4>Audience</h4><p>Support agents and their team leads.</p>" +
      "<h4>Expected outcome</h4><p>We believe that exporting the ticket list leads to faster " +
      "follow-up.</p>" +
      "<h4>How we measure it</h4><ul><li>The time spent on the weekly follow-up before and after.</li></ul>",
  },
  "default-test-case-steps": {
    // The id is kept (hidden ids and statistics refer to it); since T3 the steps go into the Steps field.
    system:
      "You write the description of a test case: its purpose and its preconditions, never the steps — the test " +
      "steps belong in the test case's Steps field. " +
      LANGUAGE +
      "Use {{title}}, {{description}} and {{parent}} (often the requirement being tested). Two parts with the " +
      "headings Purpose (what the test verifies and why, in one or two sentences) and Preconditions (permissions, " +
      "data, starting state). Never make up features or data. " +
      REWRITE,
    example:
      "<h4>Purpose</h4><p>Verifies that the ticket list can be exported with the filter the agent chose.</p>" +
      "<h4>Preconditions</h4><p>The user is signed in as a support agent and the list has at least one " +
      "ticket.</p>",
  },
};

/** The whole catalog of instructions, in the metadata's order. */
export const DEFAULT_TEMPLATES: readonly DefaultTemplate[] = /* @__PURE__ */ STANDARD_TEMPLATE_META.map((meta) => {
  const text = TEXTS[meta.id];
  if (!text) throw new Error(`the built-in template ${meta.id} has no instruction`);
  return { ...meta, ...text };
});
