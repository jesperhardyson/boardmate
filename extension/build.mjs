import * as esbuild from "esbuild";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { ENTRIES, esbuildOptions } from "./build-config.mjs";

const page = (css) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
  </head>
  <body>
${css ? `    <link rel="stylesheet" href="index.css" />\n` : ""}    <div id="root"></div>
    <script type="module" src="index.js"></script>
  </body>
</html>
`;

await rm("dist", { recursive: true, force: true });

// SOURCEMAP=1 npm run build — for local debugging; not shipped in the vsix.
for (const e of ENTRIES) {
  await esbuild.build(esbuildOptions(e, { sourcemap: process.env.SOURCEMAP === "1" }));
}

for (const e of ENTRIES) {
  await mkdir(`dist/${e}`, { recursive: true });
  // An entry without CSS (the menu handler) gets no stylesheet link, so its hidden page makes no failing request.
  await writeFile(`dist/${e}/index.html`, page(existsSync(`dist/${e}/index.css`)));
}

console.log("built dist/ for:", ENTRIES.join(", "));
