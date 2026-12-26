// Finds app texts without a German translation: string literals shown in <Txt>/<H>, in label/title/body props and in
// t('…') calls, checked against the DE table and the patterns in src/i18n.ts. Texts with {variables} are matched as
// written (dynamic sentences are covered by PATTERNS). Usage: node scripts/check-i18n.mjs [--strict]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const i18n = fs.readFileSync(path.join(ROOT, 'i18n.ts'), 'utf8');

// The DE keys: '…': '…' entries (single-quoted, escapes kept as written).
const keys = new Set();
for (const m of i18n.matchAll(/'((?:[^'\\]|\\.)*)'\s*:\s*['"`]/g)) keys.add(m[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\'));
const patterns = [];
for (const m of i18n.matchAll(/^\s*\[\/(.+)\/([a-z]*),\s*'/gm)) {
  try { patterns.push(new RegExp(m[1], m[2])); } catch { /* not a pattern line */ }
}
// Not words to translate: placeholder art captions (mono, "editorial · …") and sample values such as an IBAN.
const ignore = (s) => /^editorial · /.test(s) || /^[A-Z]{2}\d{2}[\d ]+$/.test(s);
const known = (s) => ignore(s) || keys.has(s) || patterns.some((p) => p.test(s));

const files = [];
const walk = (d) => {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) walk(p);
    else if (/\.tsx$/.test(f.name)) files.push(p);
  }
};
walk(ROOT);

const found = new Map(); // text -> first place
const add = (text, where) => {
  const s = text.replace(/\s+/g, ' ').trim();
  if (s.length < 2 || !/[A-Za-z]{2}/.test(s) || /^[\w.-]+$/.test(s) && !/\s/.test(s) && s.length < 3) return;
  if (!found.has(s)) found.set(s, where);
};
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  const rel = path.relative(ROOT, f);
  const at = (i) => `${rel}:${src.slice(0, i).split('\n').length}`;
  // <Txt …>Plain text</Txt> and <H …>Plain text</H> (no {…} inside)
  for (const m of src.matchAll(/<(Txt|H)\b[^>]*>([^<{}]+)<\/\1>/g)) if (!/\braw\b/.test(m[0].slice(0, m[0].indexOf('>')))) add(m[2], at(m.index));
  // label="…", title="…", body="…", sub="…"
  for (const m of src.matchAll(/\b(label|title|body|sub|placeholder)="([^"]+)"/g)) add(m[2], at(m.index));
  // t('…')
  for (const m of src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'\)/g)) add(m[1].replace(/\\'/g, "'"), at(m.index));
}

const missing = [...found].filter(([s]) => !known(s));
for (const [s, where] of missing) console.log(`missing DE: "${s}"  (${where})`);
console.log(`\n${found.size} texts checked, ${missing.length} without a German translation.`);
process.exit(process.argv.includes('--strict') && missing.length ? 1 : 0);
