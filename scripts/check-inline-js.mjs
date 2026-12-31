import { readdir, readFile } from "node:fs/promises";

const root = new URL("../public/", import.meta.url);
const files = (await readdir(root)).filter(name => name.endsWith(".html"));
let checked = 0;
let failed = 0;

for (const file of files) {
  const html = await readFile(new URL(file, root), "utf8");
  const tags = html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi);
  let index = 0;
  for (const match of tags) {
    if (/\bsrc\s*=/.test(match[1])) continue;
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

const activityBook = await readFile(new URL("activity-book.html", root), "utf8");
if (activityBook.includes("'+tr(10)+'")) {
  failed++;
  console.error("activity-book.html contains a leaked translation expression.");
}
const coverUsesLocalizedSubtitle = activityBook.includes("const coverSubtitle=tr(10);") &&
  activityBook.includes('<p class="cover-sub">'+coverSubtitle+'</p>');
if (!coverUsesLocalizedSubtitle) {
  failed++;
  console.error("activity-book.html cover subtitle must use the selected language translation.");
}

const coloringBook = await readFile(new URL("coloring-book.html", root), "utf8");
const usageCheck = coloringBook.indexOf("fetch('/api/usage'");
const firstGeneration = coloringBook.indexOf("fetch('/api/generate'");
if (usageCheck < 0 || firstGeneration < 0 || usageCheck > firstGeneration) {
  failed++;
  console.error("coloring-book.html must verify available credits before starting page generation.");
}

const bankMatch = activityBook.match(/const wordBank=\{([\s\S]*?)\};/);
if (!bankMatch) {
  failed++;
  console.error("activity-book.html word bank was not found.");
} else {
  const levels = [...bankMatch[1].matchAll(/\b(easy|middle|hard):\[([^\]]+)\]/g)];
  if (levels.length !== 3) {
    failed++;
    console.error("activity-book.html must define all three age-level word banks.");
  }
  for (const [, level, source] of levels) {
    const words = [...source.matchAll(/'([A-Z]+)'/g)].map(match => match[1]);
    if (words.length < 30 || new Set(words).size !== words.length) {
      failed++;
      console.error("activity-book.html " + level + " word bank must contain at least 30 unique words.");
    }
  }
}

const mazeHasOpenings = activityBook.includes("if(q.t&&!(y===0&&x===0))") &&
  activityBook.includes("!(y===N-1&&x===N-1))");
if (!mazeHasOpenings) {
  failed++;
  console.error("activity-book.html maze must have an open entrance and exit.");
}
if (!activityBook.includes("a=rand(max-2)+2")) {
  failed++;
  console.error("activity-book.html math generator must keep addition operands below the age-level maximum.");
}

console.log(`Checked ${checked} inline script(s) across ${files.length} HTML file(s).`);
if (failed) process.exit(1);
