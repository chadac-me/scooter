// The sheets service: the IronCalc app, and each open workbook held here as the
// authoritative copy. Tabs and the CLI send edits as IronCalc diffs or ops; the
// server applies them and forwards the diffs to every other tab.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { applyOps, hasDiffs, read, sheets } from './engine.mjs';
import * as store from './store.mjs';

const port = Number(process.env.PORT || 2741);
const staticDir = process.env.IRONCALC_STATIC;
const SAVE_DELAY_MS = 800;

/** name -> { model, clients: Map<id, res>, timer, saving, pending } */
const open = new Map();

const book = (name) => {
  const key = store.checkName(name);
  let b = open.get(key);
  if (!b) {
    b = { name: key, model: store.load(key), clients: new Map(), timer: null, saving: Promise.resolve(), pending: 0 };
    open.set(key, b);
  }
  return b;
};

// One save at a time per book, so an older copy never lands last.
const save = (b) => {
  clearTimeout(b.timer);
  b.timer = null;
  b.pending += 1;
  const done = b.saving.then(() => store.saveAsync(b.name, b.model));
  b.saving = done.catch((e) => console.error(`saving ${b.name}:`, e.message)).finally(() => { b.pending -= 1; });
  return done;
};

const scheduleSave = (b) => {
  clearTimeout(b.timer);
  b.timer = setTimeout(() => save(b).catch(() => {}), SAVE_DELAY_MS);
};

// Synchronous: the process exits right after, mid-save or not.
const flushAll = () => {
  for (const b of open.values()) if (b.timer || b.pending) { clearTimeout(b.timer); store.save(b.name, b.model); }
};

const broadcast = (b, diffs, except) => {
  const data = `data: ${Buffer.from(diffs).toString('base64')}\n\n`;
  for (const [id, res] of b.clients) if (id !== except) res.write(data);
};

// Drops a book nobody has open, once saved, so the file is read fresh next time.
const release = async (b) => {
  if (b.clients.size) return;
  if (b.timer) save(b).catch(() => {});
  await b.saving;
  if (!b.clients.size && !b.timer && !b.pending && open.get(b.name) === b) open.delete(b.name);
};

const body = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => resolve(Buffer.concat(chunks)));
  req.on('error', reject);
});

const json = (res, status, value) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
};

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' };

const serveStatic = (res, rel) => {
  if (!staticDir) return json(res, 503, { error: 'IRONCALC_STATIC is not set' });
  const target = path.join(staticDir, path.normalize(`/${rel}`));
  const file = fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(staticDir, 'index.html');
  res.writeHead(200, {
    'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
    // Hashed asset names; the page itself must be re-read.
    'cache-control': file.endsWith('index.html') ? 'no-cache' : 'public, max-age=31536000, immutable',
  });
  fs.createReadStream(file).pipe(res);
};

const routes = async (req, res, url) => {
  const p = url.pathname;
  if (p === '/api/health') return json(res, 200, { ok: true, dir: store.dir, open: [...open.keys()] });
  if (p === '/api/books' && req.method === 'GET') return json(res, 200, store.list());
  if (p === '/api/books' && req.method === 'POST') {
    const { name } = JSON.parse(await body(req));
    store.create(name);
    return json(res, 201, { name: store.checkName(name) });
  }
  const m = /^\/api\/books\/([^/]+)(?:\/(bytes|xlsx|events|diffs|ops|read|sheets|release))?$/.exec(p);
  if (!m) return serveStatic(res, p);
  const name = decodeURIComponent(m[1]);
  if (!store.exists(name)) return json(res, 404, { error: `no workbook named ${JSON.stringify(name)}` });
  // Read first: from book() to applying an edit must not yield to release.
  const payload = req.method === 'POST' ? await body(req) : null;
  const b = book(name);
  switch (m[2]) {
    // Before the file is replaced: forget this copy, unless a tab is on it.
    case 'release': {
      const tabs = b.clients.size;
      if (tabs) return json(res, 409, { error: `${JSON.stringify(b.name)} is open in ${tabs} tab${tabs > 1 ? 's' : ''}` });
      await release(b);
      return json(res, 200, { released: b.name });
    }
    case 'bytes':
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' });
      return res.end(Buffer.from(b.model.toBytes()));
    case 'xlsx': {
      await (b.timer ? save(b) : b.saving);
      res.writeHead(200, {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(b.name)}.xlsx`,
        'cache-control': 'no-store',
      });
      fs.createReadStream(store.file(b.name)).pipe(res);
      return release(b);
    }
    case 'events': {
      const id = url.searchParams.get('client') || String(Math.random());
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      res.write(': open\n\n');
      b.clients.set(id, res);
      const ping = setInterval(() => res.write(': ping\n\n'), 25000);
      req.on('close', () => { clearInterval(ping); b.clients.delete(id); release(b); });
      return;
    }
    case 'diffs': {
      if (req.method !== 'POST') break;
      const diffs = new Uint8Array(payload);
      b.model.applyExternalDiffs(diffs);
      b.model.flushSendQueue();
      broadcast(b, diffs, url.searchParams.get('client'));
      scheduleSave(b);
      return json(res, 200, { ok: true });
    }
    case 'ops': {
      if (req.method !== 'POST') break;
      applyOps(b.model, JSON.parse(payload));
      const diffs = b.model.flushSendQueue();
      if (hasDiffs(diffs)) broadcast(b, diffs);
      await save(b);
      json(res, 200, { ok: true, tabs: b.clients.size });
      return release(b);
    }
    case 'read': {
      const out = read(b.model, url.searchParams.get('range'));
      json(res, 200, out);
      return release(b);
    }
    case 'sheets': {
      json(res, 200, sheets(b.model));
      return release(b);
    }
    default: break;
  }
  json(res, 405, { error: 'method not allowed' });
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  // Whatever prefix the proxy leaves on, the routes are the path from /api/ or /assets/ on.
  const tail = /\/(?:api|assets)\/.*$/.exec(url.pathname);
  url.pathname = tail ? tail[0] : '/';
  try {
    await routes(req, res, url);
  } catch (e) {
    if (!res.headersSent) json(res, 400, { error: e.message });
    else res.end();
  }
});

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { flushAll(); process.exit(0); });
server.listen(port, '0.0.0.0', () => console.log(`ironcalc on :${port}, workbooks in ${store.dir}`));
