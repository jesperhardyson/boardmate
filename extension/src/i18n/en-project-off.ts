// The notice when Boardmate is off for the project (ui/ProjectOffNotice). Every AI surface shows it,
// so the strings are their own tiny module instead of a key in one entry's string table.
import { tr } from "./en";
export const OFF_TITLE = "Boardmate is off for this project";
export const OFF_BODY = "A project administrator can turn it on in Project settings → Boardmate.";
export const OFF_LINK = "Open project settings";

const off = (name: string, en: string): string => tr("project-off", name) ?? en;
export const offTitle = (): string => off("OFF_TITLE", OFF_TITLE);
export const offBody = (): string => off("OFF_BODY", OFF_BODY);
export const offLink = (): string => off("OFF_LINK", OFF_LINK);
