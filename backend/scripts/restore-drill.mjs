// Backup test (restore drill) on the TEST SERVER's database (demo data only): practises bringing a database back with
// the same Cloudflare tools a real restore would use, without any personal data leaving Cloudflare.
//   1. Exports the test server's D1 database (read only) and loads the export into a temporary database in the EU.
//   2. Checks that every table has the same number of rows in the copy.
//   3. Proves Time Travel restore works: a test change on the copy is undone by restoring the copy to a bookmark.
//   4. Deletes the copy.
// The live database is never exported here; before each deploy it gets a Time Travel restore point (backend.yml).
// The log shows table names and row counts only. Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
// Free plan: the copy counts as one of the account's databases while it exists, and loading it writes every row once
// (fine while the database is well under the daily free write allowance).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = 'zeitmit-staging'; // the test server's database, never the live one
const COPY = 'zeitmit-restore-drill';
const WRANGLER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', '.bin', 'wrangler');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-drill-'));
const dump = path.join(work, 'export.sql');
const started = Date.now();

// Wrangler runs outside the project folder, so databases are found by name through the Cloudflare API.
const wrangler = (args) => execFileSync(WRANGLER, args, { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
// One or more SQL statements (separated by ";"); the result rows of all of them.
const rows = (db, sql) => JSON.parse(wrangler(['d1', 'execute', db, '--remote', '--json', '--command', sql])).flatMap((r) => r.results ?? []);
// Row counts per table: one small statement per table, sent together.
const countRows = (db, tables) =>
  Object.fromEntries(rows(db, tables.map((t) => `SELECT '${t}' AS t, COUNT(*) AS n FROM "${t}"`).join('; ')).map((r) => [r.t, r.n]));
const dropCopy = () => {
  try {
    wrangler(['d1', 'delete', COPY, '-y']);
  } catch {
    // not there
  }
};
// A failed wrangler call: its own error text (the end of what it printed), not the command line.
const why = (e) => `${e?.stdout ?? ''} ${e?.stderr ?? ''}`.replace(/\s+/g, ' ').trim().slice(-500) || String(e?.message ?? e).slice(0, 300);

// The test server's database is made by the first deploy that includes the test server.
const exists = JSON.parse(wrangler(['d1', 'list', '--json'])).some((d) => d.name === SOURCE);
if (!exists) {
  console.log(`::notice::Backup test skipped: the test server's database (${SOURCE}) doesn't exist yet. The next deploy makes it.`);
  process.exit(0);
}

let failed = false;
try {
  // 1) The source tables, counted before and after the export (rows can change while it runs).
  const tables = rows(SOURCE, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").map((r) => r.name);
  if (!tables.length) throw new Error("the test server's database has no tables");
  const odd = tables.find((t) => !/^\w+$/.test(t));
  if (odd) throw new Error(`unexpected table name: ${odd}`);
  const before = countRows(SOURCE, tables);
  wrangler(['d1', 'export', SOURCE, '--remote', '--output', dump, '-y']);
  const after = countRows(SOURCE, tables);
  const sizeKb = Math.round(fs.statSync(dump).size / 1024);

  // 2) A fresh copy from the export, in the EU like the real databases.
  dropCopy();
  wrangler(['d1', 'create', COPY, '--jurisdiction', 'eu']);
  wrangler(['d1', 'execute', COPY, '--remote', '--file', dump, '-y']);
  const copy = countRows(COPY, tables);

  const off = [];
  let total = 0;
  console.log('Table: source → copy (rows)');
  for (const t of tables) {
    const lo = Math.min(before[t], after[t]);
    const hi = Math.max(before[t], after[t]);
    const ok = copy[t] >= lo && copy[t] <= hi;
    total += copy[t] ?? 0;
    console.log(`  ${ok ? '✓' : '✗'} ${t}: ${lo === hi ? lo : `${lo}–${hi} (changed during the export)`} → ${copy[t]}`);
    if (!ok) off.push(`${t} (source ${lo === hi ? lo : `${lo}–${hi}`}, copy ${copy[t]})`);
  }
  if (off.length) throw new Error(`the copy doesn't match the test server's database: ${off.join(', ')}`);

  // 3) Time Travel on the copy: remember this moment, make a test change, restore, and the change must be gone.
  const bookmark = JSON.parse(wrangler(['d1', 'time-travel', 'info', COPY, '--json'])).bookmark;
  if (!bookmark) throw new Error('no Time Travel bookmark for the copy');
  rows(COPY, 'CREATE TABLE drill_marker (x INTEGER)');
  wrangler(['d1', 'time-travel', 'restore', COPY, '--bookmark', bookmark, '--json']);
  let undone = false;
  for (let i = 0; i < 6 && !undone; i++) {
    undone = rows(COPY, "SELECT name FROM sqlite_master WHERE name = 'drill_marker'").length === 0;
    if (!undone) await new Promise((r) => setTimeout(r, 5000));
  }
  if (!undone) throw new Error('Time Travel restore did not undo the test change on the copy');

  const secs = Math.round((Date.now() - started) / 1000);
  console.log(`::notice::Backup test passed in ${secs} s: ${tables.length} tables and ${total} rows copied from the test server's database (export ${sizeKb} KB) and checked; Time Travel undid a test change on the copy.`);
} catch (e) {
  failed = true;
  console.log(`::error::Backup test failed: ${why(e)}`);
} finally {
  dropCopy();
  fs.rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
