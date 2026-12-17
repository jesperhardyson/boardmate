// The field panel's run view and the result dialog (lazy chunk and the fieldresult entry): kept out of en-panel.ts so
// the work item's startup script doesn't carry them. `t` takes these, the panel's and the shared keys.
import { en, enForm, tr } from "./en";
import { enPanel, t as panelT, type PanelStringKey } from "./en-panel";

export { fill } from "./en";

export const enRun = {
  // Several fields in one run
  "multi.tabs": "Fields in the suggestion",
  "multi.none": "No suggestion for {field}",
  "multi.apply": "Use in {field}",
  "multi.applyAll": "Use all",
  "multi.written": "Written to {field}",
  // Run mode (the focus view)
  "run.target": "to the {field} field",
  "run.working": "Reading the work item and writing a suggestion…",
  "run.stop": "Stop",
  "run.apply": "Use in field",
  "run.again": "Run again",
  "run.saveHint": "{field} is updated in the form — save the work item to keep it.",
  "run.tabs": "The suggestion and the field's current value",
  "run.tabProposal": "Suggestion",
  "run.tabOriginal": "Original",
  // Images in the field
  "run.image": "Image {n}",
  "run.imageLostOne": "1 image will be lost if you use the suggestion.",
  "run.imageLostMany": "{n} images will be lost if you use the suggestion.",
  // Standard templates that only show text: nothing is written, the response can be copied.
  "run.textOnlyTarget": "Shown as text — not written to the work item",
  "run.copy": "Copy",
  "run.copied": "Copied",
  "run.copyFailed": "Couldn't copy — select the text and copy it yourself.",
  "builtOn.label": "Based on:",
  "builtOn.unreadOne": "Couldn't read the wiki page.",
  "builtOn.unreadMany": "Couldn't read {n} wiki pages.",
  // After Use in field, and the result dialog (the focus view for long results)
  "run.undo": "Undo",
  "run.done": "Done",
  "run.undoFailed": "Couldn't undo — change the field in the form yourself.",
  "result.current": "Current",
  "result.suggested": "Suggested",
  "result.empty": "The field is empty.",
  "result.unread": "Couldn't read the field's current value.",
  "result.subtitle": "#{id} {title}",
  "result.badConfig": "The suggestion couldn't be shown. Close the dialog and run the template again.",
} as const;

type All = typeof en & typeof enForm & typeof enPanel & typeof enRun;

export type RunStringKey = keyof All;

export function t(key: RunStringKey): string {
  return Object.hasOwn(enRun, key) ? (tr("panel-run", key) ?? enRun[key as keyof typeof enRun]) : panelT(key as PanelStringKey);
}
