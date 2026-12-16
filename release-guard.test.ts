import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

// The publishing workflows: who may publish, with which token, under which version, and to whom the dev package is shared.
const workflow = (name: string) => readFileSync(join(import.meta.dirname, ".github/workflows", name), "utf8");

/** The job's text: from `  <name>:` to the next job at the same level. */
function job(yml: string, name: string): string {
  const start = yml.indexOf(`\n  ${name}:\n`);
  expect(start, name).toBeGreaterThan(-1);
  const rest = yml.slice(start + 1);
  const next = rest.slice(1).search(/\n  [a-z][a-z0-9-]*:\n/);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

test("ci.yml: publish-prod fails without an explicit version", () => {
  const j = job(workflow("ci.yml"), "publish-prod");
  expect(j).toMatch(/VERSION: \$\{\{ inputs\.version \}\}/);
  expect(j).toMatch(/if \[ -z "\$VERSION" \]; then[\s\S]*?A version is required[\s\S]*?exit 1/);
});

test("ci.yml: publish-prod runs only on a manual prod run, after verify, unshared", () => {
  const j = job(workflow("ci.yml"), "publish-prod");
  // Only from main (a manual run on another branch must not publish), and behind the `production` environment.
  expect(j).toContain("if: github.event_name == 'workflow_dispatch' && inputs.track == 'prod' && github.ref == 'refs/heads/main'");
  expect(j).toMatch(/^    environment: production$/m);
  expect(j).toMatch(/needs: verify/);
  expect(j).toMatch(/--overrides-file extension\/overrides\.prod\.json/);
  expect(j).toMatch(/require\('\.\/extension\/overrides\.prod\.json'\)\.id/);
  expect(j).not.toMatch(/--share-with/);
});

test("ci.yml: publish-dev shares with vars.ADO_SHARE_ORG only, with no hard-coded org fallback", () => {
  const j = job(workflow("ci.yml"), "publish-dev");
  expect(j).toMatch(/SHARE_ORG: \$\{\{ vars\.ADO_SHARE_ORG \}\}/);
  // No `vars.*_ORG || 'some-org'` fallback: a package must never be shared with a guessed org.
  expect(workflow("ci.yml")).not.toMatch(/_ORG\s*\|\|/);
  expect(j).toMatch(/if \[ -z "\$SHARE_ORG" \]; then[\s\S]*?exit 0/);
});

// Global PATs stop working on 2026-12-01: both publish jobs sign in to Entra ID with workload identity
// federation (no secret) and keep VSCE_PAT only as a fallback until the Entra path has published once.
test("the marketplace-token action signs in with Entra ID, masks the token and falls back to VSCE_PAT", () => {
  const action = readFileSync(join(import.meta.dirname, ".github/actions/marketplace-token/action.yml"), "utf8");
  expect(action).toMatch(/using: composite/);
  expect(action).toMatch(/if: inputs\.client-id != ''\s*\n\s+uses: azure\/login@[0-9a-f]{40} # v2/);
  expect(action).toMatch(/allow-no-subscriptions: true/);
  expect(action).toContain("az account get-access-token --resource 499b84ac-1321-427f-aa17-267ca6975798");
  expect(action.match(/::add-mask::\$token/g)).toHaveLength(2);
  // The token is a masked step output, never written to GITHUB_ENV (which every later step would see).
  expect(action).toContain('echo "token=$token" >> "$GITHUB_OUTPUT"');
  expect(action).not.toContain("GITHUB_ENV");
  expect(action).toMatch(/outputs:\s*\n\s+token:/);
  expect(action).not.toMatch(/echo "?\$token"?\s*$/m);
});

for (const name of ["publish-dev", "publish-prod"]) {
  test(`ci.yml: ${name} gets an OIDC token through the action and publishes with PUBLISH_TOKEN`, () => {
    const j = job(workflow("ci.yml"), name);
    expect(j).toMatch(/permissions:\s*\n\s+id-token: write\s*\n\s+contents: read/);
    expect(j).toMatch(
      /uses: \.\/\.github\/actions\/marketplace-token\s*\n\s+with:\s*\n\s+client-id: \$\{\{ vars\.AZURE_CLIENT_ID \}\}\s*\n\s+tenant-id: \$\{\{ vars\.AZURE_TENANT_ID \}\}\s*\n\s+pat: \$\{\{ secrets\.VSCE_PAT \}\}/,
    );
    // The local action needs the checkout first.
    expect(j.indexOf("actions/checkout@")).toBeLessThan(j.indexOf("./.github/actions/marketplace-token"));
    expect(j).toContain('--token "$PUBLISH_TOKEN"');
    // Install and build first; the token is fetched right before the publish and only the publish step gets it.
    const at = (needle: string) => {
      const i = j.indexOf(needle);
      expect(i, needle).toBeGreaterThan(-1);
      return i;
    };
    expect(at("- run: npm ci")).toBeLessThan(at("./.github/actions/marketplace-token"));
    expect(at("- run: npm run build")).toBeLessThan(at("./.github/actions/marketplace-token"));
    expect(at("./.github/actions/marketplace-token")).toBeLessThan(at("- name: Publish to Marketplace"));
    expect(j).toMatch(/- id: token\s*\n\s+uses: \.\/\.github\/actions\/marketplace-token/);
    expect(j).toMatch(/env:\s*\n\s+PUBLISH_TOKEN: \$\{\{ steps\.token\.outputs\.token \}\}\s*\n\s+run: \|/);
    // The job-level env has no token.
    expect(j.slice(0, at("steps:"))).not.toContain("PUBLISH_TOKEN");
    expect(j).not.toMatch(/ADO_SERVICES_(PAT|ORG)/);
  });
}

test("no workflow publishes with the PAT directly", () => {
  expect(workflow("ci.yml")).not.toMatch(/--token "\$VSCE_PAT"/);
});

test("entra-whoami.yml: manual only, prints the Marketplace profile id", () => {
  const yml = workflow("entra-whoami.yml");
  const on = yml.split(/^on:\s*$/m)[1]!.split(/^[a-z]/m)[0]!;
  expect(on.match(/^  [a-z_]+:/gm)).toEqual(["  workflow_dispatch:"]);
  expect(yml).toMatch(/^permissions:\s*\n\s+id-token: write\s*\n\s+contents: read\s*$/m);
  expect(yml).toContain("_apis/profile/profiles/me");
  expect(yml).toContain("allow-no-subscriptions: true");
});

test("ci.yml: the package artifact and the published dev VSIX get the same run-numbered version", () => {
  const ci = workflow("ci.yml");
  const versions = [...ci.matchAll(/^\s+VERSION: (.+)$/gm)].map((m) => m[1]);
  // package-vsix and publish-dev number by run; publish-prod takes the explicit version input.
  expect(versions.length).toBe(3);
  expect(versions.filter((v) => v.includes("github.run_number"))).toHaveLength(2);
  expect(versions).toContain("${{ inputs.version }}");
});

test("ci.yml: run-numbered dev versions start above the 0.1.x the Marketplace already has", () => {
  // Hardyson.boardmate-preview reached 0.1.194 in the old repository; run numbers restarted after the move,
  // and the Marketplace refuses a version that doesn't increase.
  const ci = workflow("ci.yml");
  const numbered = [...ci.matchAll(/^\s+VERSION: (.+)$/gm)].map((m) => m[1]).filter((v) => v.includes("github.run_number"));
  expect(numbered).toHaveLength(2);
  for (const v of numbered) expect(v).toMatch(/0\.2\./);
});

test("ci.yml: publish-dev waits for Marketplace validation so a rejected package fails the job", () => {
  // tfx's own wait crashes (undefined versions), so tfx exits early and our poller decides.
  const ci = workflow("ci.yml");
  expect(ci).toContain("--no-wait-validation");
  expect(ci).toMatch(/node extension\/marketplace-validation\.mjs "\$PUBLISHER" "\$EXTENSION_ID" "\$VERSION"/);
});

test("ci.yml: publish-dev runs one at a time and a newer push cancels an older publish (versions can't race)", () => {
  const job = workflow("ci.yml").split(/^  publish-dev:/m)[1]!.split(/^  [a-z-]+:/m)[0]!;
  expect(job).toMatch(/concurrency:\s*\n\s+group: publish-dev\s*\n\s+cancel-in-progress: true/);
});

test("ci.yml: one PR job, docs and site skipped, older runs cancelled, VSIX artifact on demand", () => {
  const ci = workflow("ci.yml");
  expect(ci).toMatch(
    /^concurrency:\s*\n\s+group: ci-\$\{\{ github\.event_name \}\}-\$\{\{ github\.ref \}\}\s*\n\s+cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/m,
  );
  // The product site (site/) has its own workflow (site.yml), so it never runs this one.
  expect(ci.match(/paths-ignore: \["docs\/\*\*", "\*\*\/\*\.md", "design\/\*\*", "site\/\*\*"\]/g)).toHaveLength(2);
  const job = (name: string) => ci.split(new RegExp(`^  ${name}:`, "m"))[1]!.split(/^  [a-z-]+:/m)[0]!;
  expect(job("verify")).toContain("if: github.event_name != 'push'");
  expect(job("package-vsix")).toContain("if: github.event_name == 'workflow_dispatch'");
  expect(job("publish-dev")).not.toContain("needs:");
  expect(job("publish-prod")).toContain("needs: verify");
});

test("ci.yml: publish-prod requires a CHANGELOG.md entry before building, and adds What's new before publishing", () => {
  const j = job(workflow("ci.yml"), "publish-prod");
  const check = j.indexOf('node extension/changelog.mjs check "$VERSION"');
  const install = j.indexOf("- run: npm ci");
  const whatsNew = j.indexOf("node extension/changelog.mjs whats-new");
  const publish = j.indexOf("npx --no-install tfx extension publish");
  expect(check).toBeGreaterThan(-1);
  expect(check).toBeLessThan(install);
  expect(whatsNew).toBeGreaterThan(install);
  expect(whatsNew).toBeLessThan(publish);
  // The dev listing is untouched.
  expect(job(workflow("ci.yml"), "publish-dev")).not.toContain("changelog.mjs");
});

test("ci.yml: a push to main or a manual run is never cancelled by a newer run; only PR runs are", () => {
  const ci = workflow("ci.yml");
  const top = ci.split(/^jobs:/m)[0]!;
  expect(top).toContain("group: ci-${{ github.event_name }}-${{ github.ref }}");
  expect(top).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}");
  expect(top).not.toMatch(/cancel-in-progress: true/);
  expect(job(ci, "publish-prod")).toMatch(/group: publish-prod\s*\n\s+cancel-in-progress: false/);
});

test("ci.yml and site.yml: read-only by default, third-party actions pinned by commit SHA, tfx pinned through the lockfile", () => {
  for (const name of ["ci.yml", "site.yml"]) expect(workflow(name), name).toMatch(/^permissions:\s*\n\s+contents: read\s*$/m);
  // Every workflow, so a new one is covered without anyone remembering to add it here.
  const names = readdirSync(join(import.meta.dirname, ".github/workflows")).filter((n) => /\.ya?ml$/.test(n));
  expect(names).toEqual(expect.arrayContaining(["ci.yml", "site.yml", "entra-whoami.yml"]));
  const files = [
    ...names.map(workflow),
    readFileSync(join(import.meta.dirname, ".github/actions/marketplace-token/action.yml"), "utf8"),
  ];
  for (const yml of files) {
    const refs = [...yml.matchAll(/^\s*(?:- )?uses: (\S+)(.*)$/gm)].filter((m) => !m[1]!.startsWith("./"));
    expect(refs.length).toBeGreaterThan(0);
    for (const m of refs) expect(m[0], m[1]).toMatch(/@[0-9a-f]{40} # v\d+/);
  }
  expect(workflow("ci.yml")).not.toMatch(/npx tfx-cli/);
  const ext = JSON.parse(readFileSync(join(import.meta.dirname, "extension/package.json"), "utf8"));
  expect(ext.devDependencies["tfx-cli"]).toMatch(/^\d+\.\d+\.\d+$/);
});

test("ci.yml: both package and publish-prod reject a version that is not x.y.z before it reaches --override", () => {
  const ci = workflow("ci.yml");
  for (const name of ["package-vsix", "publish-prod"]) {
    const j = job(ci, name);
    expect(j, name).toContain('[[ "$VERSION" =~ ^[0-9]+\\.[0-9]+\\.[0-9]+$ ]]');
    expect(j.indexOf('=~ ^[0-9]+'), name).toBeLessThan(j.indexOf("--override"));
  }
});

test("ci.yml: publish-dev checks the merge result (lint, typecheck, tests, build) before it publishes", () => {
  const j = job(workflow("ci.yml"), "publish-dev");
  const order = ["npm ci", "npm run lint", "npm run typecheck", "npm test", "npm run build", "marketplace-token", "extension publish"];
  const at = order.map((n) => j.indexOf(n));
  expect(at.every((i) => i > -1)).toBe(true);
  expect([...at].sort((a, b) => a - b)).toEqual(at);
});

test("entra-whoami.yml: runs on main only and prints just the profile id", () => {
  const yml = workflow("entra-whoami.yml");
  expect(yml).toContain("if: github.ref == 'refs/heads/main'");
  expect(yml).toContain("--query id -o tsv");
  expect(yml).not.toMatch(/-o json/);
});
