// CVE-2026-137201. Remove this backport when upgrading to a fixed Playwright.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const bundle = resolve("node_modules/playwright/lib/transform/babelBundle.js");
const original = "2cbf6bd6513c774430b7386f9cc10d59516f07707edcfb513b4d83467f32ded4";
const patched = "808798658c689e45dc80848b2d5cf8693f2f654cd89cde9f0cce183d9f4cb7d1";

function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

function patch() {
  // Production installs can omit Playwright and the backport source together.
  if (!existsSync("node_modules/playwright/package.json")) return;
  const source = readFileSync(bundle, "utf8");
  const digest = sha256(source);
  if (digest === patched) return;
  if (digest !== original) throw new Error("Review the new Playwright Babel bundle before patching.");

  // Copy only the comparator scanner from the integrity-pinned npm semver 6.3.2.
  const semver = readFileSync("node_modules/playwright-semver/semver.js", "utf8");
  const start = semver.indexOf("function isWhitespace (char)");
  const end = semver.indexOf("Range.prototype.parseRange =");
  const scanner = semver.slice(start, end).replace(/^(?=.)/gm, "    ");
  const result = source
    .replace('    var comparatorTrimReplace = "$1$2$3";\n', "")
    .replace("    Range.prototype.parseRange = function(range) {", (line) =>
      "    // Backport the npm semver 6.3.2 range parser fix for CVE-2026-137201.\n" + scanner + line)
    .replace("range = range.replace(safeRe[t.COMPARATORTRIM], comparatorTrimReplace);",
      "range = trimComparatorWhitespace(range);")
    .replace('debug("comparator trim", range, safeRe[t.COMPARATORTRIM]);',
      'debug("comparator trim", range);');

  if (sha256(result) !== patched) throw new Error("Unexpected Playwright backport output.");
  const temporary = bundle + "." + process.pid + ".tmp";
  writeFileSync(temporary, result, { flag: "wx" });
  renameSync(temporary, bundle);
}

patch();

// Older workspaces also call this hook directly after installing with scripts disabled.
const project = JSON.parse(readFileSync("package.json", "utf8"));
if (project.devDependencies?.["playwright-minimatch"]) {
  await import("./patch-playwright-minimatch.mjs");
}
