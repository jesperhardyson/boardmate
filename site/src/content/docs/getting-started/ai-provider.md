---
title: Connect your AI provider
seoTitle: "Connect OpenAI, OpenRouter or your own AI server"
description: Reach your AI service with one shared key for the organization or a personal key per person, and what each choice means.
order: 2
---

Boardmate has no server of its own. The AI features (the field panel, the chat, Break down, test steps and the AI
checks in Insights) call your AI service straight from the browser, with a key. Until a key is available, an AI feature
shows a form where you can add your own key; everything else keeps working.

There are two ways to provide the key. An administrator chooses in **Organization settings › Boardmate › AI
connection**.

| | Personal keys | Shared key |
|---|---|---|
| Set by | Each person, the first time they use an AI feature | An administrator, once |
| Who can read the key | Only that person | **Everyone who uses Boardmate** in the organization |
| Providers | OpenRouter, OpenAI, Azure OpenAI, OpenAI-compatible | OpenRouter, OpenAI, OpenAI-compatible |

A personal key always wins over the shared key.

## Shared key

1. Open **Organization settings › Boardmate › AI connection** (**Collection settings** on Server) and choose **Shared key**.
2. Choose the **provider** (OpenRouter, OpenAI or OpenAI-compatible). OpenRouter and OpenAI use their fixed address; for
   OpenAI-compatible you enter the address of your own server (see [Your own AI server](#your-own-ai-server)).
3. Check the **model**. The recommended model is filled in: `openai/gpt-4.1-mini` for OpenRouter, `gpt-4.1-mini` for
   OpenAI.
4. Enter the **API key** (optional for an OpenAI-compatible server) and select **Save**.

The key field is cleared after saving, and the key is never shown again. Leave it blank to keep the saved key, but only
for the same address: for a new address, enter the key again. **Remove key** (**Remove setting** when no key is saved)
removes the whole saved setting; also revoke the key at the provider.

<div class="callout callout-warning">

Everyone who can use Boardmate in the organization can read the shared key with the browser's developer tools, and can
replace it. Use a key made only for Boardmate, and set a spending limit at the provider.

</div>

**Each person confirms it.** The first time someone uses the shared key, and whenever its provider, model or key
changes (and, for an OpenAI-compatible server, its address), Boardmate shows **Confirm the AI setting** (or **The AI setting has changed**) with what changed. Nothing is
sent until they choose **Use this setting and send**. Boardmate can't show who changed the setting, so people should
ask an administrator if they didn't expect a change.

## Personal keys

With no shared key, each person sees **Your AI key** the first time they open an AI feature. The key is stored in
Azure DevOps under that person's account, and only they can read it. Nothing has to be set up for the organization.
Under each AI feature, **Change key** replaces it.

Choose the provider, check the model and enter the key, then **Save**. Azure OpenAI and OpenAI-compatible services also
need their **address**.

## Notes per provider

| Provider | What to know |
|---|---|
| OpenRouter | Fixed address. Use a model that supports tool calls, for example `openai/gpt-4.1-mini`. |
| OpenAI | Fixed address. Recommended: `gpt-4.1-mini`. |
| Azure OpenAI | Personal keys only. The address is `https://<resource>.openai.azure.com/openai/v1` (the v1 API, no `?api-version=`), and the model is your **deployment name**. |
| OpenAI-compatible | Personal or shared. Any service with the OpenAI chat completions API that supports streaming and tool calls. Enter its `https://…/v1` address. |

<div class="callout callout-note">

The service must accept calls from the browser (CORS). A hosted provider needs an API key and https; your own server
may need no key, and can use https or http to localhost. Boardmate never follows redirects from the AI
service. Anthropic isn't offered yet.

</div>

## Your own AI server

An organization can run its own model server (for example Ollama, LiteLLM or vLLM) and point everyone at it with the
shared **OpenAI-compatible** provider, or each person can add it as a personal key.

1. Choose **OpenAI-compatible** and enter the **address**: the base URL ending in `/v1`, for example
   `https://ai.contoso.local/v1`.
2. Enter the **model** name as the server knows it, and a **key** if the server needs one. The key is optional.
3. **Save.**

Rules for the address:

- It must be `https`. `http` is allowed only for `localhost`, `127.0.0.1` and `[::1]`, and the address can't contain a
  user name, password, query or fragment.
- The server must allow Boardmate's origin through **CORS**, because the browser calls it directly. On Azure DevOps
  Services allow both `https://hardyson.gallerycdn.vsassets.io` and `https://hardyson.gallery.vsassets.io` (the work item
  form and the hubs use different ones). On Azure DevOps Server it is your server's own origin
  (scheme, host and port, without the collection path), for example `https://ado.contoso.local`. For Ollama, set
  `OLLAMA_ORIGINS=https://hardyson.gallerycdn.vsassets.io,https://hardyson.gallery.vsassets.io`. Without it the chat says it can't reach the AI service. If
  calls are still refused, the AI server's log or the browser's network panel shows the Origin to allow.
- On top of CORS, browsers may ask for permission, or block the call, when a page on the internet calls a local or
  private-network address (localhost, an intranet). The AI server may then need to answer the browser's private-network
  preflight.
- Every person sees the full address on the confirmation card and must confirm it, and again whenever the provider,
  model, key or address changes.
- A shared `http://localhost` address means each person's browser calls their own computer, so the model has to run on
  every machine.

## Where content goes

Under each AI feature a line says where content goes, for example "Content is sent to OpenRouter with the
organization's shared key." Content goes from the browser straight to that provider, under your agreement with it, and
you pay the provider for what the model uses. See
[Data, permissions and the AI provider](/docs/security/data-and-permissions/).

## Next

[Choose which projects](/docs/getting-started/projects/) use Boardmate.
