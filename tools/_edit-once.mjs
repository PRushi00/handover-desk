// One-off text edit helper used during scaffolding. Args: file, from-file, to-file.
import { readFileSync, writeFileSync } from "node:fs";
const [file, fromF, toF] = process.argv.slice(2);
const text = readFileSync(file, "utf8");
const from = readFileSync(fromF, "utf8");
const to = readFileSync(toF, "utf8");
if (!text.includes(from)) { console.error("not found in " + file); process.exit(1); }
writeFileSync(file, text.replace(from, to));
console.log("edited " + file);
