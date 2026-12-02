import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const groups = [
  ["tests", ".test.mjs"],
  ["test", ".test.js"],
  ["analysis/test", ".test.js"]
];

// Supported Node versions differ in how they handle glob and directory arguments.
const files = groups.flatMap(([directory, suffix]) => {
  const matches = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(suffix))
    .map((entry) => join(directory, entry.name))
    .sort();
  if (!matches.length) throw new Error(`No *${suffix} files found in ${directory}`);
  return matches;
});

const { error, status } = spawnSync(process.execPath, ["--test", ...files, ...process.argv.slice(2)], { stdio: "inherit" });
if (error) throw error;
process.exitCode = status ?? 1;
