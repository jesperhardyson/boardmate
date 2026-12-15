---
title: Common issues
seoTitle: "Troubleshoot Boardmate: common messages and fixes"
description: Messages you may see in Boardmate, what they mean and what to do about them.
order: 1
---

## "Set up your AI provider"

There is no AI key to use yet. Add your own key in the form the feature shows, or ask an administrator to save a
shared key in **Organization settings › Boardmate › AI connection**; see
[Connect your AI provider](/docs/getting-started/ai-provider/).

## "The AI response could not be used, try again"

The AI service answered, but not in a form Boardmate could use, so nothing was written. Select **Run again**.

## The AI service doesn't respond

The chat and the panels say what happened:

- **Try again** sends the request again; if the service is overloaded, it shows how many seconds to wait.
- If the conversation got too long for the model, start a new conversation.
- If the key or the model is the problem, there's no Try again: replace your personal key with **Change key**, or ask
  an administrator to fix the shared key in **AI connection**.
- If the provider limits your requests or your credits have run out, the message says so; check your account at the
  provider.

## "Can't reach the AI service" with your own AI server

The browser couldn't call the server. Check that the address is right and uses `https` (`http` works only for
`localhost`, `127.0.0.1` and `[::1]`), and that the server allows Boardmate's origin through CORS:
`https://hardyson.gallerycdn.vsassets.io` and `https://hardyson.gallery.vsassets.io` on Services (the work item form and
the hubs differ; for Ollama, `OLLAMA_ORIGINS=https://hardyson.gallerycdn.vsassets.io,https://hardyson.gallery.vsassets.io`), your server's own origin (no collection path) on Azure DevOps
Server. Browsers may also ask for permission, or block the call, when a page on the
internet calls a local or private-network address (localhost, an intranet); the AI server may then need to answer the
browser's private-network preflight. If it is still refused, the AI server's log or the browser's network panel shows
the Origin to allow. A shared `http://localhost` address means each person's browser calls their own computer. See
[Your own AI server](/docs/getting-started/ai-provider/#your-own-ai-server).

## The chat says a tool isn't available (Azure DevOps Server)

On Server, code search needs the **Search** extension, and sprint and flow questions need **Analytics**. Wiki and work
item search still work without Search, with simpler searches. Ask a collection administrator to turn the missing one on;
the rest of the chat keeps working. If the chat says the Analytics version Boardmate uses isn't supported (410), the
server is too old for it and turning Analytics on won't help. See
[Install from the Marketplace](/docs/getting-started/install/).

## A suggestion didn't reach the field

- After **Use in field**, the text is only in the form: **save the work item** to keep it.
- "Couldn't update the … field – it's read-only or the value wasn't accepted" means Azure DevOps refused the value;
  nothing was changed in that field.
- For test steps, "The steps changed — run again" means someone changed them after the suggestion; nothing was written.

## A template is missing

The field doesn't exist on that work item type, the template doesn't apply to the type, or the project has hidden it
under **Prompt templates**. If the wrong field is used, check **Fields and roles** in the project settings.

## Work items from another project aren't shown

Boardmate works on the current project only. The sidebar says "#… is in another project" and loads nothing, and the
chat doesn't find work items from other projects. Open the work item from its own project.

## I can't find the Boardmate menu items

They are in the **…** menu on cards on sprint and Kanban boards, on rows in backlogs and query results, and in the work
item's toolbar: **Ask Boardmate**, **Boardmate Insights**, **Boardmate: Break down** and **Boardmate: Test steps**.

## Changes don't show on the board

Extensions can't refresh a board. After approving a change or creating children from the sidebar, refresh the board or
reload the work item.

## Long results and test steps

Long field suggestions and the test steps table open in a wide side panel, so you can read them side by side with the
current value. Close it with the close button or <kbd>Esc</kbd>.
