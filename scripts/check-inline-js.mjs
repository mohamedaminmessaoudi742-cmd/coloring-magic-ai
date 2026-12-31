import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const root = new URL("../public/", import.meta.url);
const files = (await readdir(root)).filter(name => name.endsWith(".html"));
let checked = 0;
let failed = 0;

for (const file of files) {
  const html = await readFile(new URL(file, root), "utf8");
  const tags = html.matchAll(/<script\\b([^>]*)>([\\s\\S]*?)<\\/script>/gi);
  let index = 0;
  for (const match of tags) {
    if (/\\bsrc\\s*=/.test(match[1])) continue;
    index++;
    try {
      new Function(match[2]);
      checked++;
    } catch (error) {
      failed++;
      console.error(`${file} inline script ${index}: ${error.message}`);
    }
  }
}

console.log(`Checked ${checked} inline script(s) across ${files.length} HTML file(s).`);
if (failed) process.exit(1);
