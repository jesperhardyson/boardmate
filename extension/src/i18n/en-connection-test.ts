// The AI connection panel's Test connection button and its results. Its own file: en-connection.ts is in some
// entries' initial script, and these strings are only needed where the panel (a lazy chunk) is shown.
import { localize } from "./localize";
export const CONNECTION_TEST = /* @__PURE__ */ localize("connection-test", "CONNECTION_TEST", {
  test: "Test connection",
  tested: {
    ok: "Connected.",
    modelNotListed: "Connected, but the model {model} isn't in the server's model list. Check the name.",
    blocked: "The browser couldn't reach the AI service. The address may be wrong, the server may be down, or it may not accept requests from this page.",
    /** Only for an OpenAI-compatible server: the organization controls its settings. */
    allowOrigin: "Allow {origin} in the server's CORS settings.",
    privateNetwork: "The address is on a private network, so the browser may also block it: Chrome may ask you to allow access to local network devices.",
    keyRefused: {
      401: "The AI service didn't accept the key. It may be wrong, expired or removed.",
      403: "The AI service refused the request with this key. The key may not be allowed to use this model.",
    },
    needsKey: "The AI server needs a key. Enter one and test again.",
    notFound: "Nothing was found at this address. Check the address and the model.",
    timeout: "The AI service didn't answer in time. Check the address, or try again.",
    status: "The AI service answered with an error (status {status}).",
    /** Something in the panel failed while testing (reading the form or the saved key), not the AI service's answer. */
    failed: "The test couldn't run. Try again.",
  },
} as const);
