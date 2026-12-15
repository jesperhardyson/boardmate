// The focus view's parts (lazy chunk): only needed once a template runs, so the panel's first paint (the template
// list) doesn't carry them. field-actions.tsx loads this module right after it mounts, so the view is usually ready
// before the first click. The run itself (reading the form, the template's values, the stream) is here too.
export { RunView } from "./run-view";
export { BuiltOn } from "./built-on";
export { runTemplate } from "./run-template";
