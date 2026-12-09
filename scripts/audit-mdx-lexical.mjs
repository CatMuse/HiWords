#!/usr/bin/env node
// Development-only audit: no Obsidian runtime and no network access.
import { build } from 'esbuild';
import { parseHTML } from 'linkedom';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const [input, output] = process.argv.slice(2);
if (!input || !output) throw Error('Usage: node scripts/audit-mdx-lexical.mjs dictionary.mdx new-report.json');
const bundle = await build({ stdin: { contents: `export {MdxReader} from './src/dictionary/mdx-reader';export {mdxLexical} from './src/dictionary/mdx-lexical';export {isLexicalContent,validateLexicalContent} from './src/lexical/validation';`, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', write: false });
const api = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const bytes = await readFile(input);
const reader = await api.MdxReader.open(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const { document } = parseHTML('<html><body></body></html>');
const report = { sha256: createHash('sha256').update(bytes).digest('hex'), keys: reader.entryCount, checked: 0, complete: 0, inflections: 0, unknown: 0, invalid: 0, multiCandidates: 0, fields: {}, examples: { unknown: [], invalid: [], multiple: [] } };
// Inspect private index only in this development audit, avoiding a runtime enumeration API.
for (const word of reader.keys.keys()) {
 const articles = reader.lookup(word);
 if (articles.length > 1) { report.multiCandidates++; if (report.examples.multiple.length < 8) report.examples.multiple.push({ word, candidates: articles.map(a => a.label || a.word) }); }
 for (const article of articles) {
  report.checked++;
  const entry = api.mdxLexical(document, article);
  if (!entry) { if (/class="od-infl"/.test(article.html)) report.inflections++; else { report.unknown++; if (report.examples.unknown.length < 8) report.examples.unknown.push(word); } continue; }
  const issues = api.validateLexicalContent(entry);
  if (!api.isLexicalContent(entry) || issues.length) { report.invalid++; if (report.examples.invalid.length < 8) report.examples.invalid.push({ word, issues }); continue; }
  report.complete++;
  for (const key of Object.keys(entry)) report.fields[key] = (report.fields[key] || 0) + 1;
 }
 if (report.checked % 10000 === 0) console.error(`Checked ${report.checked} articles`);
}
await writeFile(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(report));
if (report.invalid || report.unknown) process.exitCode = 1;
