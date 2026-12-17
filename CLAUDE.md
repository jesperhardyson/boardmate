# Boardmate

The instructions for AI assistants in this repo are kept in one place:

**→ Read [`.github/copilot-instructions.md`](.github/copilot-instructions.md)**

That file is the canonical source (project overview, architecture, security rules,
language conventions, build/versioning). What comes next is in [`docs/roadmap.md`](docs/roadmap.md).

Key points:

- **English only, except translations.** UI source text, prompts, rules, eval, docs, code comments and commit
  messages are in English; only `extension/src/i18n/<lang>-*.ts` (not `en-*`) hold another language. The assistant
  answers in the language the user writes in; with nothing to go by, in the organization's language.
- **Azure DevOps Services and Azure DevOps Server 2022 and newer.** Older Server versions are not supported.
- **Source marker:** chat answers cite documentation with `[source:key]`; the prompt, the stream
  parser and the renderer must use the same form.
