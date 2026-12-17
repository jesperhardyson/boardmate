// The hub's frame: menu and links. Separate file so the hub doesn't carry other views' strings.
import { tr } from "./en";
export const enHub = {
  "hub.nav": "Hub menu",
  "hub.menu": "Menu",
  "hub.collapse": "Collapse menu",
  "hub.expand": "Expand menu",
  "hub.chat": "Chat",
  "hub.chatDesc": "Ask about the project and its work items",
  "hub.context": "Project context",
  "hub.contextDesc": "Rules and facts the assistant follows",
  "hub.help": "Help",
  "hub.helpDesc": "What Boardmate can do and where to find it",
  "hub.templates": "Prompt templates",
  "hub.settings": "Settings",
  "hub.newTab": "(opens in a new tab)",
  "hub.feedback": "Send feedback",
} as const;

export type HubStringKey = keyof typeof enHub;

export function t(key: HubStringKey): string {
  return tr("hub", key) ?? enHub[key];
}
