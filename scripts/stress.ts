// Converts every HTML file below the folders given and compares each result
// with its page. Any difference is a bug in the converter or the comparison.
//   node scripts/stress.ts /usr/share/doc

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contentRoots, parseHtml } from '../src/html.ts';
import { toMarkdown } from '../src/markdown.ts';
import { linkDifference, markdownSays, pageSays, wordDifference } from '../src/twin.ts';

function* htmlFiles(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) yield* htmlFiles(join(dir, e.name));
    else if (e.isFile() && /\.html?$/.test(e.name)) yield join(dir, e.name);
  }
}

const BASE = 'https://example.com/';
let files = 0;
let words = 0;
let bad = 0;
for (const file of process.argv.slice(2).flatMap((d) => [...htmlFiles(d)])) {
  const roots = contentRoots(parseHtml(readFileSync(file, 'utf8')));
  const page = pageSays(roots, BASE);
  const twin = markdownSays(toMarkdown(roots, BASE), BASE);
  const problem = wordDifference(page, twin) ?? linkDifference(page, twin);
  files += 1;
  words += page.words.length;
  if (problem) {
    bad += 1;
    console.log(`${file}\n  ${problem}`);
  }
}
console.log(`${files} pages, ${words} words, ${bad} with a difference`);
process.exitCode = bad || !files ? 1 : 0;
