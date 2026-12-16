import { describe, expect, test } from "vitest";
import { redactSecrets } from "./redact";

const MASK = "«redacted»";
const lines = (s: string) => s.split("\n").length;

describe("redactSecrets: key=value", () => {
  test("masks the value after a keyword, also inside longer names", () => {
    expect(redactSecrets("password=hunter2")).toBe(`password=${MASK}`);
    expect(redactSecrets("DB_PASSWORD = hunter2\nnext")).toBe(`DB_PASSWORD = ${MASK}\nnext`);
    expect(redactSecrets("accessToken: abc123")).toBe(`accessToken: ${MASK}`);
    expect(redactSecrets('"ClientSecret": "s3cr3t",')).toBe(`"ClientSecret": "${MASK}",`);
  });

  test("an unquoted value ends at ; (connection strings)", () => {
    expect(redactSecrets("token=abc;")).toBe(`token=${MASK};`);
    expect(redactSecrets("Server=db;Password=pw1;User=sa")).toBe(`Server=db;Password=${MASK};User=sa`);
  });

  test("a quoted value is masked to its closing quote, also with the other quote kind inside", () => {
    expect(redactSecrets(`password="it's a secret" rest`)).toBe(`password="${MASK}" rest`);
    expect(redactSecrets(`secret='say "hi"' rest`)).toBe(`secret='${MASK}' rest`);
  });

  test("a backslash-escaped quote inside a quoted value doesn't end it", () => {
    const out = redactSecrets(`password="abc\\"def" rest`);
    expect(out).not.toContain("def");
    expect(out).toBe(`password="${MASK}" rest`);
  });

  test("a quoted value without a closing quote is masked to the end of the line", () => {
    expect(redactSecrets(`password="abc\nnext`)).toBe(`password="${MASK}\nnext`);
  });

  test("web.config style key and value", () => {
    expect(redactSecrets(`<add key="ApiKey" value="xyz" />`)).toBe(`<add key="ApiKey" value="${MASK}" />`);
  });

  test("leaves text without secrets alone", () => {
    const code = "const tokenizer = new Tokenizer();\nconst path = '/a/b';";
    expect(redactSecrets(code)).toBe(code);
  });
});

describe("redactSecrets: private key blocks", () => {
  test("masks a whole block and keeps the line count", () => {
    const text = "before\n-----BEGIN RSA PRIVATE KEY-----\nAAAA\nBBBB\n-----END RSA PRIVATE KEY-----\nafter";
    const out = redactSecrets(text);
    expect(out).not.toContain("AAAA");
    expect(out).not.toContain("BBBB");
    expect(out.startsWith("before\n")).toBe(true);
    expect(out.endsWith("\nafter")).toBe(true);
    expect(lines(out)).toBe(lines(text));
  });

  test("a block without an END marker is masked to the end, line count kept", () => {
    const text = "x\n-----BEGIN PRIVATE KEY-----\nAAAA\nBBBB";
    const out = redactSecrets(text);
    expect(out).not.toContain("AAAA");
    expect(out).not.toContain("BBBB");
    expect(lines(out)).toBe(lines(text));
  });

  test("a public key or certificate is left alone", () => {
    const text = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----";
    expect(redactSecrets(text)).toBe(text);
  });

  test("two blocks are both masked", () => {
    const text = "-----BEGIN PRIVATE KEY-----\nA1\n-----END PRIVATE KEY-----\nmid\n-----BEGIN EC PRIVATE KEY-----\nB2\n-----END EC PRIVATE KEY-----";
    const out = redactSecrets(text);
    expect(out).not.toMatch(/A1|B2/);
    expect(out).toContain("mid");
    expect(lines(out)).toBe(lines(text));
  });
});

describe("redactSecrets: time", () => {
  test("stays near-linear on large hostile input", () => {
    const time = (n: number) => {
      const inputs = [
        "password=".repeat(n),
        "-----BEGIN ".repeat(n),
        `password="${"a".repeat(n * 5)}`,
        "token: ".repeat(n) + "\n".repeat(n),
      ];
      const t0 = performance.now();
      for (const s of inputs) redactSecrets(s);
      return performance.now() - t0;
    };
    time(2000); // warm up
    const small = Math.max(time(20_000), 1);
    const large = time(200_000);
    // 10x the input: a quadratic algorithm would take ~100x; allow generous headroom for noise.
    expect(large).toBeLessThan(small * 40);
  });
});
