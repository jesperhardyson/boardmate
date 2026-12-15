import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Root directory: shared/src -> repo root
const REPO_ROOT = resolve(__dirname, "../..");
const SCAN = ["extension/src", "shared/src", "eval"];
const FORBIDDEN = /api-version=7\.1|["']7\.1(-preview\.\d+)?["']/;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

describe("ADO api-version", () => {
  it("no source file hardcodes api-version 7.1 (ADO Server 2022 supports at most 7.0)", () => {
    const hits: string[] = [];
    for (const root of SCAN) {
      for (const file of sourceFiles(join(REPO_ROOT, root))) {
        readFileSync(file, "utf8")
          .split("\n")
          .forEach((line, i) => {
            if (FORBIDDEN.test(line)) hits.push(`${file.slice(REPO_ROOT.length + 1)}:${i + 1}: ${line.trim()}`);
          });
      }
    }
    expect(hits).toEqual([]);
  });

  it("the version constants are 7.0 variants", async () => {
    const { ADO_API_VERSION, ADO_API_VERSION_EXTENSION_DATA, ADO_API_VERSION_COMMENTS } = await import("./ado-api");
    expect(ADO_API_VERSION).toBe("7.0");
    expect(ADO_API_VERSION_EXTENSION_DATA).toBe("7.0-preview.1");
    expect(ADO_API_VERSION_COMMENTS).toBe("7.0-preview.3");
  });
});
