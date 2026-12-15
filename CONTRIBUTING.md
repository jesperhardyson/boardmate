# Contributing to Boardmate

Thanks for your interest. Bug reports, ideas and pull requests are welcome.

## Issues

- **Bugs and ideas:** open an issue, or use **Send feedback** inside Boardmate, which prefills one. Issues are public:
  leave out work item content, organization names and anything confidential.
- **Security issues:** never in a public issue; see [SECURITY.md](SECURITY.md).

## Pull requests

1. Fork the repository and create a branch: `feature/<short-name>` or `fix/<short-name>`.
2. Make the change, with tests. Requires Node.js 22 or later.

   ```bash
   npm ci
   npm run lint && npm run typecheck && npm test && npm run build
   ```

   For changes to the product site: `cd site && npm ci && npm test`.
3. Write the commit messages and the pull request title as [Conventional Commits](https://www.conventionalcommits.org):
   `feat: …`, `fix: …`, `docs: …`, `test: …`, `chore: …`, `refactor: …`; a breaking change gets `!` (`feat!: …`).
4. Open the pull request against `main`. CI runs the same checks.

Pull requests are merged by the maintainer; by contributing you agree that your contribution is licensed under the
[Apache License 2.0](LICENSE).

## Conventions

- **English only**: UI text, prompts, docs, code comments and commit messages.
- **Azure DevOps Services and Azure DevOps Server 2022 and newer**; older Server versions are not supported.
- **Security rules come first.** Read the security rules in
  [`.github/copilot-instructions.md`](.github/copilot-instructions.md) before changing anything that calls Azure
  DevOps or an AI provider: the Azure DevOps token goes only to the page's own Azure DevOps addresses, the AI key only to the AI
  provider, every credentialed call refuses redirects, and nothing is written without the user's approval.
- **Use synthetic test data** only, in tests and when trying the extension.

## Trying your build in Azure DevOps

See [Trying a build in your own organization](README.md#trying-a-build-in-your-own-organization) in the README.

## Code of conduct

This project follows the [Code of Conduct](CODE_OF_CONDUCT.md).
