# Privacy policy requirements

What the privacy policy (`site/src/pages/legal/privacy.astro`) and the other legal pages must state, derived from
[`data-inventory.md`](data-inventory.md). The owner reviews the legal pages before each release that changes them.

## Roles

- **The extension:** Hardyson processes no personal data on the customer's behalf. Content goes from the user's
  browser to Azure DevOps and to the AI provider the customer or user chose, under the customer's own agreements with
  Microsoft and that provider. Hardyson is neither controller nor processor for it, so no DPA is needed; the DPA page
  explains this.
- **The AI provider** is the customer's own supplier, not a subprocessor of Hardyson.
- **Microsoft** (Azure DevOps, including Extension Data) is the customer's own platform, not a subprocessor.
- **The product site and support email:** Hardyson is the controller.

## What the policy must say about the extension

- No Boardmate server, no telemetry, no analytics, no error reporting: nothing from the extension reaches Hardyson.
- Settings, templates and AI keys are stored in the customer's Azure DevOps organization (Extension Data); a shared key
  can be read by everyone who uses the extension in the organization.
- The chat lives in the browser's session storage; test questions the user saves live in its local storage.
- What is sent to the AI provider, and that the provider's terms and region apply.
- Send feedback opens a prefilled public GitHub issue that the user can edit; nothing is sent unless the user submits
  it, and GitHub's privacy statement applies.

## What the policy must say about the site and support

- The site is hosted on GitHub Pages, with no cookies and no analytics.
- GitHub processes IP addresses and request details to deliver the pages and keep the service secure; Hardyson does
  not receive these logs. Legal basis: legitimate interest.
- Support email (support@hardyson.se): kept as long as needed to handle the message. Legal basis: legitimate interest.

## Rights and contact

- GDPR rights for the data Hardyson holds (support emails), answered within one month.
- Extension data is deleted by the customer in Azure DevOps; Hardyson cannot reach it.
- The supervisory authority (IMY in Sweden).
- Contact: support@hardyson.se.

## Changes

A new outgoing host, a server, telemetry or a new subprocessor changes the policy: update this file, the data
inventory, the threat model and the legal pages in the same PR, with a new "Last updated" date.
