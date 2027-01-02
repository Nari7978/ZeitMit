// Checks that the app only uses the text sizes and corner radii on its scales (TEXT_SIZES and RADII in src/theme.ts).
// It looks at literal values: `size={N}` on Txt, H, buttons and chips, `fontSize: N` / `fontSize={N}`, `borderRadius: N`
// and `radius={N}` / `radius: N`.
// Computed sizes (fitSize(), size / 2 …) aren't checked. Usage: node scripts/check-sizes.mjs [--strict]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const theme = fs.readFileSync(path.join(root, 'theme.ts'), 'utf8');
const scale = (name) => new Set(theme.match(new RegExp(`export const ${name} = \\[([^\\]]+)\\]`))[1].split(',').map((x) => Number(x.trim())));
const TEXT = scale('TEXT_SIZES');
const RADII = scale('RADII');

const files = [];
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.tsx?$/.test(e.name)) files.push(p);
  }
};
walk(root);

const off = [];
const textSeen = new Set();
const radiiSeen = new Set();
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  const at = (i) => `${path.relative(path.join(root, '..'), file)}:${src.slice(0, i).split('\n').length}`;
  // Text components, and the label size of buttons and chips. A tag runs to the first ">" outside {…}: props such as
  // onPress={() => …} contain ">" themselves.
  for (const open of src.matchAll(/<(Txt|H|PrimaryButton|SecondaryButton|TextButton|Chip)\b/g)) {
    let i = open.index + open[0].length, depth = 0, quote = null;
    for (; i < src.length; i++) {
      const c = src[i];
      if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; }
      else if (depth > 0 && (c === "'" || c === '"' || c === '`')) quote = c;
      else if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    const m = src.slice(open.index, i).match(/\bsize=\{(\d+(?:\.\d+)?)\}/);
    if (!m) continue;
    const v = Number(m[1]);
    textSeen.add(v);
    if (!TEXT.has(v)) off.push(`${at(open.index)} text size ${v}`);
  }
  for (const m of src.matchAll(/fontSize(?::\s*|=\{)(\d+(?:\.\d+)?)\b(?!\s*[?*/+-])/g)) {
    const v = Number(m[1]);
    textSeen.add(v);
    if (!TEXT.has(v)) off.push(`${at(m.index)} fontSize ${v}`);
  }
  for (const m of src.matchAll(/(?:borderRadius:\s*|\bradius=\{|\bradius:\s*)(\d+(?:\.\d+)?)\b(?!\s*[?*/+-])/g)) {
    const v = Number(m[1]);
    radiiSeen.add(v);
    if (!RADII.has(v)) off.push(`${at(m.index)} radius ${v}`);
  }
}

console.log(`${textSeen.size} text sizes and ${radiiSeen.size} corner radii in use; ${off.length} off the scale.`);
for (const o of off) console.log(`  ${o}`);
if (off.length && process.argv.includes('--strict')) process.exit(1);
