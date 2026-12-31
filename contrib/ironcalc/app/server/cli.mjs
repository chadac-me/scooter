// `ironcalc`: the agent's way into the workbooks. Talks to the sheets service when it
// runs, so open tabs update; otherwise edits the .xlsx in place with the same engine.
import { applyOps, cellCount, read, sheets } from './engine.mjs';
import fs from 'node:fs';
import path from 'node:path';
import * as store from './store.mjs';

const port = Number(process.env.IRONCALC_PORT || 2741);
const base = `http://127.0.0.1:${port}/api`;

const USAGE = `ironcalc: read and edit the workbooks in ${store.dir} (the sheets service)

  ironcalc list                               workbooks, newest first
  ironcalc new BOOK                           create BOOK.xlsx
  ironcalc sheets BOOK                        sheet names and used ranges
  ironcalc read BOOK [RANGE] [--inputs]       values as TSV (--inputs: formulas as typed); --json for both
  ironcalc set BOOK RANGE VALUE...            one row of values from RANGE's top-left; "=..." is a formula
  ironcalc set BOOK RANGE --json '[[...]]'    rows of values
  ironcalc set BOOK RANGE --tsv < file        rows of values from tab-separated stdin
  ironcalc set ... --replace                  with any set form: clear RANGE first, in the same edit
  ironcalc clear BOOK RANGE                   clear contents
  ironcalc style BOOK RANGE PATH VALUE        e.g. font.b true | num_fmt '$#,##0.00' | fill.color '#FFF2CC'
  ironcalc width BOOK RANGE PX                column widths
  ironcalc freeze BOOK SHEET ROWS [COLUMNS]   frozen panes
  ironcalc add-sheet BOOK NAME | rename-sheet BOOK OLD NEW | delete-sheet BOOK NAME
  ironcalc apply BOOK < ops.json              a JSON array of ops (see server/engine.mjs applyOps)
  ironcalc link BOOK [RANGE]                  the URL that opens BOOK in the sheets service, RANGE selected
  ironcalc import FILE.xlsx [BOOK] [--force]  copy an .xlsx in as BOOK (default: the file's name)

RANGE is A1 or A1:C9, optionally Sheet!A1:C9; without a sheet, the selected one.
set parses numbers, dates and percentages; start a value with ' to keep it as text.
`;

const die = (msg) => { process.stderr.write(`ironcalc: ${msg}\n`); process.exit(1); };

// A reader that stops early, like head, is not an error.
process.stdout.on('error', (e) => { if (e.code === 'EPIPE') process.exit(0); throw e; });

const stdin = async () => {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
};

// null when the service isn't running.
const call = async (path, init) => {
  let res;
  try {
    res = await fetch(`${base}${path}`, init);
  } catch (e) {
    if (e.cause?.code === 'ECONNREFUSED') return null;
    die(`the sheets service did not answer (${e.cause?.message || e.message}); an edit may still land, so read before retrying`);
  }
  const out = await res.json();
  if (!res.ok) die(out.error || res.statusText);
  return out;
};

const enc = encodeURIComponent;

const withBook = async (name, path, offline) => {
  store.checkName(name);
  const online = await call(`/books/${enc(name)}/${path}`);
  if (online) return online;
  if (!store.exists(name)) die(`no workbook named ${JSON.stringify(name)} in ${store.dir}`);
  return offline(store.load(name));
};

const SLOW_MS = 5000;

const seconds = (start) => `${((Date.now() - start) / 1000).toFixed(1)}s`;

const edit = async (name, ops) => {
  store.checkName(name);
  const start = Date.now(), cells = cellCount(ops);
  const slow = setInterval(() => process.stderr.write(
    `ironcalc: still applying ${cells ? `${cells} cells` : `${ops.length} ops`} to ${name} (${seconds(start)}); ` +
    'it completes even if this command is killed, so read before retrying\n'), SLOW_MS);
  const online = await call(`/books/${enc(name)}/ops`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ops),
  }).finally(() => clearInterval(slow));
  const took = Date.now() - start > 1000 ? ` in ${seconds(start)}` : '';
  if (online) return console.log(online.tabs ? `ok${took} (${online.tabs} open tab${online.tabs > 1 ? 's' : ''} updated)` : `ok${took}`);
  if (!store.exists(name)) die(`no workbook named ${JSON.stringify(name)} in ${store.dir}`);
  const model = store.load(name);
  applyOps(model, ops);
  store.save(name, model);
  console.log('ok (saved; the sheets service is not running)');
};

// The user's URL for the service: its own origin, or /c/<id>/ on the main host.
const serviceUrl = () => {
  const service = process.env.IRONCALC_SERVICE || 'sheets';
  const origin = process.env.SCOOTER_SERVICES_ORIGIN;
  if (origin) return `${origin.replace(/\/$/, '')}/${service}/`;
  const conv = process.env.CONVERSATION_ID, host = process.env.CONVERSATION_URL;
  if (!conv || !host) die('no SCOOTER_SERVICES_ORIGIN or CONVERSATION_ID and CONVERSATION_URL to build a link from');
  return `${new URL(host).origin}/c/${enc(conv)}/${service}/`;
};

const tsv = (rows) => rows.map((r) => r.map((v) => String(v).replace(/[\t\n]/g, ' ')).join('\t')).join('\n');

const [cmd, ...args] = process.argv.slice(2);
const flag = (f) => { const i = args.indexOf(f); if (i < 0) return false; args.splice(i, 1); return true; };
const need = (n) => { if (args.length < n) die(`${cmd}: missing arguments\n\n${USAGE}`); };

try {
  switch (cmd) {
    case 'list': {
      const books = (await call('/books')) || store.list();
      console.log(books.length ? books.map((b) => `${b.name}\t${b.modified}`).join('\n') : `(no workbooks in ${store.dir})`);
      break;
    }
    case 'new': {
      need(1);
      const out = await call('/books', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: args[0] }) });
      if (!out) store.create(args[0]);
      console.log(store.file(args[0]));
      break;
    }
    case 'sheets': {
      need(1);
      const out = await withBook(args[0], 'sheets', (m) => sheets(m));
      console.log(out.map((s) => `${s.name}\t${s.range ?? '(empty)'}`).join('\n'));
      break;
    }
    case 'read': {
      const asJson = flag('--json'), inputs = flag('--inputs');
      need(1);
      const [name, range] = args;
      const q = range ? `?range=${enc(range)}` : '';
      const out = await withBook(name, `read${q}`, (m) => read(m, range));
      if (asJson) console.log(JSON.stringify(out, null, 1));
      else console.log(`# ${out.sheet}!${out.range ?? '(empty)'}\n${tsv(inputs ? out.inputs : out.values)}`);
      break;
    }
    case 'set': {
      const asJson = flag('--json'), asTsv = flag('--tsv'), replace = flag('--replace');
      need(asTsv ? 2 : 3);
      const [name, range, ...rest] = args;
      let values;
      if (asJson) values = JSON.parse(rest.join(' '));
      else if (asTsv) values = (await stdin()).replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
      else values = [rest];
      if (!Array.isArray(values) || !values.every(Array.isArray)) die('values must be rows: [[...], ...]');
      await edit(name, [...(replace ? [{ op: 'clear', range }] : []), { op: 'set', range, values }]);
      break;
    }
    case 'clear': need(2); await edit(args[0], [{ op: 'clear', range: args[1] }]); break;
    case 'style': need(4); await edit(args[0], [{ op: 'style', range: args[1], path: args[2], value: args[3] }]); break;
    case 'width': need(3); await edit(args[0], [{ op: 'width', range: args[1], value: args[2] }]); break;
    case 'freeze': need(3); await edit(args[0], [{ op: 'freeze', sheet: args[1], rows: args[2], columns: args[3] }]); break;
    case 'add-sheet': need(2); await edit(args[0], [{ op: 'addSheet', name: args[1] }]); break;
    case 'rename-sheet': need(3); await edit(args[0], [{ op: 'renameSheet', sheet: args[1], name: args[2] }]); break;
    case 'delete-sheet': need(2); await edit(args[0], [{ op: 'deleteSheet', sheet: args[1] }]); break;
    case 'apply': need(1); await edit(args[0], JSON.parse(await stdin())); break;
    case 'link': {
      need(1);
      const [name, range] = args;
      // Reading first means a dead link fails here, not for the user.
      await withBook(name, `read${range ? `?range=${enc(range)}` : ''}`, (m) => read(m, range));
      // Keep ! and : unescaped, so the link stays readable.
      const q = (v) => enc(v).replace(/%21/g, '!').replace(/%3A/gi, ':');
      console.log(`${serviceUrl()}?book=${q(name)}${range ? `&range=${q(range)}` : ''}`);
      break;
    }
    case 'import': {
      const force = flag('--force');
      need(1);
      const src = path.resolve(args[0]);
      if (!/\.xlsx$/i.test(src)) die(`${args[0]}: not an .xlsx file`);
      if (!fs.existsSync(src)) die(`${args[0]}: no such file`);
      const name = args[1] || path.basename(src).replace(/\.xlsx$/i, '');
      store.checkName(name);
      if (store.exists(name)) {
        if (!force) die(`a workbook named ${JSON.stringify(name)} exists; pass --force to replace it`);
        // Else the server would save its copy over ours.
        await call(`/books/${enc(name)}/release`, { method: 'POST' });
      }
      fs.mkdirSync(store.dir, { recursive: true });
      const tmp = path.join(store.dir, `.import.${process.pid}.xlsx`);
      fs.copyFileSync(src, tmp);
      // Fail here, not in the user's tab.
      try {
        store.loadFile(tmp);
      } catch (e) {
        fs.rmSync(tmp, { force: true });
        die(`IronCalc can't read ${args[0]}: ${e.message.replace(`ironcalc-xlsx: ${tmp}: `, '')}`);
      }
      fs.renameSync(tmp, store.file(name));
      console.log(name);
      break;
    }
    case undefined: case 'help': case '-h': case '--help': process.stdout.write(USAGE); break;
    default: die(`unknown command ${JSON.stringify(cmd)}\n\n${USAGE}`);
  }
} catch (e) {
  die(e.message);
}
