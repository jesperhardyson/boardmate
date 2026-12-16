# Security policy

## Reporting a vulnerability

Please report security issues privately, not in a public issue:

- Use GitHub's **Report a vulnerability** button on this repository's **Security** tab (a private advisory), or
- email [support@hardyson.se](mailto:support@hardyson.se) with "Security" in the subject.

Include what you found, how to reproduce it and the version of Boardmate (shown under **Help** in the Boards hub).
We reply within 2 business days and will agree on a disclosure date with you once a fix is ready.

## Supported versions

Only the latest version on the Visual Studio Marketplace is supported. Installed extensions update themselves.

## Scope

Boardmate has no server: it runs in the user's browser inside Azure DevOps (Services or Server 2022 and newer) and calls Azure DevOps and the
AI provider the organization or the user chose. Reports about the extension's code, its handling of Azure DevOps
tokens and AI keys, prompt injection that leads to writes without approval, and the product site are in scope.
Vulnerabilities in Azure DevOps or in an AI provider's service should go to Microsoft or that provider.

The design's security rules are in [`.github/copilot-instructions.md`](.github/copilot-instructions.md) and the threat
model in [`docs/security/threat-model.md`](docs/security/threat-model.md).
