// Text and bytes with what both a browser and Node have.

export function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((sum, c) => sum + c.byteLength, 0));
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/** Invalid bytes become U+FFFD, and a byte order mark stays in the text. */
export function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
}

export function utf8ToBase64Url(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Standard base64 (with padding) of any bytes, for data: URIs. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** The caller has checked that `body` only holds base64url characters. A last character that can't form a byte is ignored. */
export function base64UrlToUtf8(body: string): string {
  const usable = body.length % 4 === 1 ? body.slice(0, -1) : body;
  const binary = atob(usable.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(usable.length / 4) * 4, "="));
  return bytesToUtf8(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

export function randomHex(byteCount: number): string {
  return [...crypto.getRandomValues(new Uint8Array(byteCount))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
