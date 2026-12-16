// Waits for the Marketplace to validate a published version and fails on a rejection.
// tfx-cli 0.24 crashes while waiting ("Cannot read properties of undefined (reading
// 'length')") when the gallery answers without `versions`, so CI publishes with
// --no-wait-validation and polls here instead.
//
// Usage: node extension/marketplace-validation.mjs <publisher> <extensionId> <version>
// The token (an Entra ID token, or the fallback PAT) is read from PUBLISH_TOKEN and never printed.

const VALIDATED_FLAG = 4; // ExtensionVersionFlags.Validated

/** The REST API sends flags as text ("validated", "none, validated"); the typed client as a number. */
function isValidated(flags) {
  if (typeof flags === "string") return flags.split(",").some((f) => f.trim().toLowerCase() === "validated");
  return typeof flags === "number" && (flags & VALIDATED_FLAG) !== 0;
}

/** @returns {{state: "valid"} | {state: "pending"} | {state: "invalid", message: string}} */
export function validationState(extension, version) {
  const v = extension?.versions?.find((x) => x.version === version);
  if (!v) return { state: "pending" };
  if (v.validationResultMessage) return { state: "invalid", message: v.validationResultMessage };
  return isValidated(v.flags) ? { state: "valid" } : { state: "pending" };
}

/** One line describing the versions the gallery returned (for the CI log when validation stalls). */
export function describeVersions(extension) {
  const versions = extension?.versions ?? [];
  if (versions.length === 0) return "no versions in the response";
  return versions
    .slice(0, 5)
    .map((v) => `${v.version} (flags ${v.flags}${v.validationResultMessage ? `, rejected: ${v.validationResultMessage}` : ""})`)
    .join(", ");
}

/** An Entra ID token is a JWT and goes as Bearer; a PAT goes as Basic with an empty user name. */
export function authorization(token) {
  return /^eyJ[\w-]*\.[\w-]+\.[\w-]*$/.test(token) ? `Bearer ${token}` : "Basic " + Buffer.from(":" + token).toString("base64");
}

/**
 * The extension from the gallery; null when the answer is transient: poll again. That is a 5xx, a network error,
 * 429 (throttled) and 404 (a just-published extension can take a moment to show up).
 */
export async function fetchExtension(publisher, extensionId, token, fetchFn = fetch) {
  const url =
    `https://marketplace.visualstudio.com/_apis/gallery/publishers/${encodeURIComponent(publisher)}` +
    `/extensions/${encodeURIComponent(extensionId)}?flags=1&api-version=7.1-preview.1`;
  let res;
  try {
    res = await fetchFn(url, {
      headers: { Authorization: authorization(token), Accept: "application/json" },
      redirect: "error",
    });
  } catch {
    return null;
  }
  if (res.status >= 500 || res.status === 404 || res.status === 429) return null;
  if (!res.ok) throw new Error(`Marketplace answered ${res.status}`);
  return res.json();
}

async function main() {
  const [publisher, extensionId, version] = process.argv.slice(2);
  const token = process.env.PUBLISH_TOKEN;
  if (!publisher || !extensionId || !version || !token) {
    console.error("usage: PUBLISH_TOKEN=… node marketplace-validation.mjs <publisher> <extensionId> <version>");
    process.exit(2);
  }
  const deadline = Date.now() + 10 * 60_000;
  for (;;) {
    const extension = await fetchExtension(publisher, extensionId, token);
    const result = extension === null ? { state: "pending" } : validationState(extension, version);
    if (result.state === "valid") {
      console.log(`Marketplace validation passed for ${extensionId} ${version}`);
      return;
    }
    if (result.state === "invalid") {
      console.error(`Marketplace rejected ${extensionId} ${version}: ${result.message}`);
      process.exit(1);
    }
    if (Date.now() > deadline) {
      console.error(`Marketplace validation of ${extensionId} ${version} still pending after 10 minutes. Gallery has: ${describeVersions(extension)}`);
      process.exit(1);
    }
    console.log(extension === null ? "The gallery has no answer yet (unavailable, throttled or not listed yet); polling again…" : `Validation pending… gallery has: ${describeVersions(extension)}`);
    await new Promise((r) => setTimeout(r, 15_000));
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    await main();
  } catch (error) {
    // A definite refusal (401, 403, a redirect…): say what happened instead of an unhandled-rejection trace.
    console.error(`Could not check Marketplace validation: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
