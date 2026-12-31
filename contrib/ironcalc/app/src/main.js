// The workbook page: loads the server's copy, then trades IronCalc diffs with it.
import './i18n-fix.js';
import init, { columnNumberFromName } from '@ironcalc/wasm';
import { IronCalc, Model } from '@ironcalc/workbook';
import '@ironcalc/workbook/style.css';
import { createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { applyRemoteDiffs } from './remote.js';
import './style.css';

const SEND_EVERY_MS = 300;
const api = new URL('api/', document.baseURI);
const client = crypto.randomUUID();
const $ = (id) => document.getElementById(id);
// A note about the link (a missing workbook or range) outlasts transient states.
let note = '';
const status = (text) => { $('status').textContent = text || note; };

const getJson = async (path, init) => {
  const res = await fetch(new URL(path, api), init);
  const out = await res.json();
  if (!res.ok) throw new Error(out.error || res.statusText);
  return out;
};

const go = (name) => {
  const url = new URL(location.href);
  url.searchParams.set('book', name);
  location.assign(url);
};

const pickBook = async () => {
  const books = await getJson('books');
  const wanted = new URLSearchParams(location.search).get('book');
  if (wanted && books.some((b) => b.name === wanted)) return { books, name: wanted };
  if (books.length) {
    if (wanted) status(note = `No workbook named "${wanted}"; showing "${books[0].name}".`);
    return { books, name: books[0].name };
  }
  await getJson('books', { method: 'POST', body: JSON.stringify({ name: 'Book1' }) });
  return { books: [{ name: 'Book1' }], name: 'Book1' };
};

const fillBar = (books, name) => {
  const select = $('books');
  for (const b of books) select.append(new Option(b.name, b.name, false, b.name === name));
  select.onchange = () => go(select.value);
  $('new').onclick = async () => {
    const wanted = prompt('Name of the new workbook');
    if (!wanted) return;
    try {
      const out = await getJson('books', { method: 'POST', body: JSON.stringify({ name: wanted }) });
      go(out.name);
    } catch (e) {
      alert(e.message);
    }
  };
  $('download').href = new URL(`books/${encodeURIComponent(name)}/xlsx`, api).href;
  document.title = `${name} · Sheets`;
};

await init();
const { books, name } = await pickBook();
fillBar(books, name);
const bookApi = (path) => new URL(`books/${encodeURIComponent(name)}/${path}`, api);

const bytes = new Uint8Array(await (await fetch(bookApi('bytes'))).arrayBuffer());
const model = Model.fromBytes(bytes, 'en');
model.flushSendQueue();
const ui = createRef();
createRoot($('app')).render(createElement(IronCalc, { model, ref: ui }));

// A link's ?range=[Sheet!]A1[:C9]: select it and scroll it into view.
const showRange = (ref) => {
  const m = /^(?:'?(.+?)'?!)?([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/i.exec(ref.trim());
  if (!m) return status(note = `Can't read the range "${ref}".`);
  const [, sheetName, c1, r1, c2 = c1, r2 = r1] = m;
  if (sheetName) {
    const i = model.getWorksheetsProperties().findIndex((s) => s.name === sheetName);
    if (i < 0) return status(note = `No sheet named "${sheetName}".`);
    model.setSelectedSheet(i);
  }
  const [top, left] = [Number(r1), columnNumberFromName(c1.toUpperCase())];
  model.setSelectedCell(top, left);
  model.setSelectedRange(top, left, Number(r2), columnNumberFromName(c2.toUpperCase()));
  model.setTopLeftVisibleCell(Math.max(1, top - 2), Math.max(1, left - 1));
  ui.current?.workbook?.refresh();
};
const range = new URLSearchParams(location.search).get('range');
// The workbook UI mounts on the next frame; select after it, or it resets the view.
if (range) requestAnimationFrame(() => setTimeout(() => showRange(range), 0));

// Our edits, sent in order: the server applies them and forwards them to other tabs.
let sending = Promise.resolve();
setInterval(() => {
  const diffs = model.flushSendQueue();
  if (diffs.length <= 1) return;
  sending = sending.then(async () => {
    const res = await fetch(bookApi(`diffs?client=${client}`), { method: 'POST', body: diffs });
    if (!res.ok) throw new Error(`save failed: ${res.status}`);
    status('');
  }).catch((e) => status(e.message));
}, SEND_EVERY_MS);

// Everyone else's edits, the agent's included.
const events = new EventSource(bookApi(`events?client=${client}`));
events.onmessage = (ev) => {
  applyRemoteDiffs(model, Uint8Array.from(atob(ev.data), (c) => c.charCodeAt(0)));
  ui.current?.workbook?.refresh();
};
// A reconnect may have missed diffs, so start over from the server's copy.
let opened = false;
events.onopen = () => { if (opened) location.reload(); opened = true; status(''); };
events.onerror = () => status('reconnecting…');
