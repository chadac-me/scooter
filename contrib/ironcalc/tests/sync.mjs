// The CLI against the running server: edits land in the .xlsx and reach an open tab.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import http from 'node:http';

const [port, wasm, remote] = process.argv.slice(2);
const { applyRemoteDiffs } = await import(remote);
const ic = await import(`${wasm}/wasm.js`);
const fs = await import('node:fs');
await ic.default({ module_or_path: fs.readFileSync(`${wasm}/wasm_bg.wasm`) });

const cli = (...args) => execFileSync('ironcalc', args).toString().trim();
const api = `http://127.0.0.1:${port}/api/books/Book`;

// A tab: the server's bytes, then its diffs over SSE.
const tab = ic.Model.fromBytes(new Uint8Array(await (await fetch(`${api}/bytes`)).arrayBuffer()), 'en');
const received = new Promise((resolve) => {
  http.get(`${api}/events?client=tab`, (res) => {
    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      const m = /^data: (.+)$/m.exec(chunk);
      if (m) { applyRemoteDiffs(tab, Buffer.from(m[1], 'base64')); resolve(); res.destroy(); }
    });
  });
});
await new Promise((r) => setTimeout(r, 200));

// One edit of several cells: the tab recalculates after all of them.
assert.match(cli('set', 'Book', 'A1', '8', '=A1*3'), /1 open tab updated/);
await received;
assert.equal(tab.getFormattedCellValue(0, 1, 2), '24');

// The tab's own edit, posted as diffs, reaches the CLI.
tab.flushSendQueue();
tab.setUserInput(0, 2, 1, 'from the tab');
const res = await fetch(`${api}/diffs?client=tab`, { method: 'POST', body: tab.flushSendQueue() });
assert.equal(res.status, 200);
assert.match(cli('read', 'Book', 'A2'), /from the tab/);
console.log('sync ok');
