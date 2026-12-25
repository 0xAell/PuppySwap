// GHSA-x3pc-7mcg-p4r2 and GHSA-69rp-mmxg-f33g. Playwright bundles minimatch inside two CommonJS files.
// Retire this backport after verifying the bundled version in a new release.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve, sep } from "node:path";

const modules = resolve("node_modules");
const bundled = [
  {
    path: "playwright-core/lib/utilsBundle.js",
    original: "2038e1ac4b79c0586367024c17adc7cbe1a06acc74c98578eaee9ef8e54b94c6",
    fixed: "0955c2bd06d1db12b0b136d63d9961b986fddb64052e998f7f3dcb2fccf6252f",
  },
  {
    path: "playwright/lib/transform/esmLoader.js",
    original: "739156817a9671e8d210bc7976b726a696e655f8ad598d891e6511f53796ae06",
    fixed: "5868579b135c740bf0003aaa603cff801d1abd3fedcb6dc384a512a529892c2e",
  },
];

const hash = text => createHash("sha256").update(text).digest("hex");
const replacements = [];
for (const bundle of bundled) {
  // Playwright may be omitted for production or installed as playwright-core alone.
  const file = resolve(modules, bundle.path);
  if (!existsSync(file)) continue;
  const matcher = resolve(modules, "playwright-minimatch");
  const manifest = JSON.parse(readFileSync(resolve(matcher, "package.json"), "utf8"));
  const entry = createRequire(file).resolve("playwright-minimatch");
  if (manifest.name !== "minimatch" || manifest.version !== "11.0.23" ||
      realpathSync(file) !== file || !entry.startsWith(matcher + sep)) {
    throw new Error("Expected a local Playwright install and minimatch 11.0.23.");
  }

  const source = readFileSync(file, "utf8");
  const digest = hash(source);
  if (digest === bundle.fixed) continue;
  if (digest !== bundle.original) throw new Error(`Review the new Playwright bundle in ${file}.`);

  const start = source.indexOf("// node_modules/balanced-match/dist/esm/index.js");
  const matcherStart = source.indexOf("// node_modules/minimatch/dist/esm/index.js", start);
  const end = source.indexOf("\n// ", matcherStart + 1);
  const updated = source.slice(0, start) +
    "// Use the pinned minimatch release for GHSA-x3pc-7mcg-p4r2.\n" +
    'var minimatch = require("playwright-minimatch").minimatch;\n' +
    source.slice(end);
  if (hash(updated) !== bundle.fixed) throw new Error(`Unexpected patch output in ${file}.`);
  replacements.push({ file, updated });
}

// Verify all inputs before replacing files, preserving modes and shared cache inodes.
for (const { file, updated } of replacements) {
  const temporary = file + "." + process.pid + ".tmp";
  writeFileSync(temporary, updated, { flag: "wx", mode: statSync(file).mode & 0o777 });
  renameSync(temporary, file);
}
