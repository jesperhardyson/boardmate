# Roadmap – Boardmate for Azure DevOps

Boardmate is free and open source, with no server: every feature runs in the user's browser inside Azure DevOps, and
AI is reached with a personal or shared key (see the README's "How AI is reached").

Product site: <https://boardmate.hardyson.se>. Ideas and bugs: [GitHub issues](https://github.com/jesperhardyson/boardmate/issues).

## Done

- **All AI in the browser:** field suggestions, Break down, Insights, the chat and its tools, and test steps run in the
  extension (`shared/src/ai/engine/`), with a personal or shared key and each user's confirmation of a shared setting.
- **Azure DevOps Server 2022 and newer:** the extension installs on Server as well as Services, and an organization can
  share its own OpenAI-compatible AI server with everyone.
- **No server:** no database, billing, licenses, usage statistics or telemetry. Feedback opens a GitHub issue.
- **Open source:** Apache License 2.0; the product site is published from this repository to GitHub Pages.

## Next

| Step | Done when |
|---|---|
| Live provider checks: streaming from the browser with OpenAI, OpenRouter, Azure OpenAI and Anthropic (CORS preflights) | Each provider's support and limits are stated; Anthropic offered if it works |
| New screenshots for the site and the Marketplace listing | The listing and the docs show the current product |
| Marketplace listing public as a Preview, published from CI | Listing approved as Preview |
| Beta: a few organizations, feedback and bugs; then remove Preview | No blocking bugs |

## Later

- **Gateway mode:** a small service an organization runs itself, so a shared key stays secret from users. Designed, not built.
