// Workbooks on disk as .xlsx, converted to and from IronCalc's bytes by xlsx.py.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { modelFromBytes, newModel } from './engine.mjs';

export const dir = process.env.IRONCALC_DIR || '/workspace/sheets';
const converter = process.env.IRONCALC_XLSX || 'ironcalc-xlsx';

// One path segment, so a name never escapes the directory.
const NAME = /^[\w][\w .()-]{0,99}$/;

export const checkName = (name) => {
  const base = String(name).replace(/\.xlsx$/i, '');
  if (!NAME.test(base)) throw new Error(`bad workbook name ${JSON.stringify(name)}: letters, digits, space, . ( ) - _`);
  return base;
};

export const file = (name) => path.join(dir, `${checkName(name)}.xlsx`);

export const list = () => {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith('.xlsx') && NAME.test(f.slice(0, -5)))
    .map((f) => ({ name: f.slice(0, -5), modified: fs.statSync(path.join(dir, f)).mtime.toISOString() }))
    .sort((a, b) => b.modified.localeCompare(a.modified));
};

export const exists = (name) => fs.existsSync(file(name));

export const loadFile = (xlsx) => {
  let bytes;
  try {
    bytes = execFileSync(converter, ['load', xlsx], { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    throw new Error(String(e.stderr || e.message).trim().split('\n').at(-1));
  }
  return modelFromBytes(bytes);
};

export const load = (name) => loadFile(file(name));

export const create = (name) => {
  if (exists(name)) throw new Error(`${checkName(name)} already exists`);
  const model = newModel(checkName(name));
  save(name, model);
  return model;
};

let saves = 0;
const tmpFor = (target) => path.join(dir, `.${path.basename(target)}.${process.pid}.${saves++}.tmp`);

// Written beside the target and renamed, so a reader never sees half a file.
export const save = (name, model) => {
  fs.mkdirSync(dir, { recursive: true });
  const target = file(name);
  const tmp = tmpFor(target);
  try {
    execFileSync(converter, ['save', tmp], { input: model.toBytes(), maxBuffer: 1 << 30 });
    fs.renameSync(tmp, target);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
};

/** save, with the conversion off the event loop. */
export const saveAsync = async (name, model) => {
  const bytes = model.toBytes();
  await fs.promises.mkdir(dir, { recursive: true });
  const target = file(name);
  const tmp = tmpFor(target);
  try {
    await new Promise((resolve, reject) => {
      const child = execFile(converter, ['save', tmp], { maxBuffer: 1 << 30 }, (e, _out, stderr) =>
        e ? reject(new Error(String(stderr || e.message).trim().split('\n').at(-1))) : resolve());
      child.stdin.end(bytes);
    });
    await fs.promises.rename(tmp, target);
  } finally {
    await fs.promises.rm(tmp, { force: true });
  }
};
