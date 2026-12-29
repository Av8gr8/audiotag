// Files on the phone, the scan cache, and safe saving.
import { AUDIO } from './engine.js';

/* ---------- small database: remembered folder, scan cache, unfinished saves ---------- */
let dbp;
const db = () => dbp ??= new Promise((ok, no) => {
  const r = indexedDB.open('audiotag', 1);
  r.onupgradeneeded = () => { for (const s of ['kv', 'songs', 'pending']) r.result.createObjectStore(s); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function tx(store, mode, fn) {
  try {
    const d = await db();
    return await new Promise((ok, no) => {
      const t = d.transaction(store, mode), q = fn(t.objectStore(store));
      t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error);
    });
  } catch { return undefined; }
}
export const get = (s, k) => tx(s, 'readonly', o => o.get(k));
export const put = (s, k, v) => tx(s, 'readwrite', o => o.put(v, k));
export const del = (s, k) => tx(s, 'readwrite', o => o.delete(k));
export const keys = s => tx(s, 'readonly', o => o.getAllKeys());

/* ---------- walking the folder ---------- */
export async function* walk(dir, path = '') {
  const subs = [];
  for await (const h of dir.values()) {
    if (h.name.startsWith('.')) continue;
    if (h.kind === 'directory') subs.push(h);
    else if (AUDIO.test(h.name)) yield { handle: h, parent: dir, dir: path, name: h.name };
  }
  for (const h of subs) yield* walk(h, path ? path + '/' + h.name : h.name);
}

/* ---------- saving ----------
   Android cannot swap a file in one step, so an interrupted save could leave half a song.
   The finished file is first parked in the app's private storage. If anything goes wrong,
   the parked copy is written again now, or the next time the folder is opened. */
async function park() { return (await navigator.storage.getDirectory()).getDirectoryHandle('saving', { create: true }); }
async function pour(handle, blob) {
  const w = await handle.createWritable();
  try { await w.write(blob); await w.close(); } catch (e) { try { await w.abort(); } catch {} throw e; }
  const got = (await handle.getFile()).size;
  if (got !== blob.size) throw new Error('The phone did not write the whole file.');
}
export async function write(item, blob) {
  if (item.mem) { item.mem = blob; item.edited = true; return; }
  const before = await item.handle.getFile();
  const stage = await park(), key = crypto.randomUUID(), parked = await stage.getFileHandle(key, { create: true });
  try { await pour(parked, blob); }
  catch (e) { await stage.removeEntry(key).catch(() => {}); throw e.name === 'QuotaExceededError' ? new Error('There is not enough free space on the phone.') : e; }
  const copy = await parked.getFile(), path = pathOf(item);
  await put('pending', key, path);
  let err;
  for (let i = 0; i < 2; i++) {
    try { await pour(item.handle, copy); err = null; break; } catch (e) { err = e; }
  }
  if (err) {
    const now = await item.handle.getFile().catch(() => null);
    const untouched = now && now.size === before.size && now.lastModified === before.lastModified;
    if (!untouched) throw new Error('The save was interrupted. A full copy is kept and will be put back when you reopen the folder.');
  }
  await del('pending', key); await stage.removeEntry(key).catch(() => {});
  if (err) throw err.name === 'NotAllowedError' ? new Error('Android did not allow changes to this file. Choose the folder again and allow editing.') : err;
}
export async function finishPending(items) {
  let n = 0;
  for (const key of await keys('pending') || []) {
    const path = await get('pending', key), item = items.find(i => pathOf(i) === path);
    if (!item) continue;
    try {
      const stage = await park(), copy = await (await stage.getFileHandle(key)).getFile();
      await pour(item.handle, copy); n++;
      await del('pending', key); await stage.removeEntry(key);
    } catch (e) { if (e.name === 'NotFoundError') await del('pending', key); }
  }
  return n;
}
export const pathOf = i => (i.dir ? i.dir + '/' : '') + i.name;
export const fileOf = i => i.mem ? Promise.resolve(i.mem) : i.handle.getFile();

/* ---------- renaming ---------- */
async function exists(dir, name) { try { await dir.getFileHandle(name); return true; } catch (e) { if (e.name === 'NotFoundError') return false; throw e; } }
async function step(item, name) {
  const h = item.handle, old = h.name;
  if (h.move) {
    try { await h.move(name); item.handle = await item.parent.getFileHandle(name); return; }
    catch { if (await exists(item.parent, name) && !await exists(item.parent, old)) { item.handle = await item.parent.getFileHandle(name); return; } }
  }
  const src = await h.getFile(), to = await item.parent.getFileHandle(name, { create: true });
  try { await pour(to, src); } catch (e) { await item.parent.removeEntry(name).catch(() => {}); throw e; }
  await item.parent.removeEntry(old); item.handle = to;
}
export async function rename(item, name) {
  if (name === item.name) return;
  if (item.mem) { item.mem = new File([item.mem], name); item.edited = true; item.name = name; return; }
  const caseOnly = name.toLowerCase() === item.name.toLowerCase();
  if (!caseOnly && await exists(item.parent, name)) throw new Error(`There is already a file called ${name}.`);
  // Phone storage ignores capitals, so a capitals-only change goes through a temporary name.
  if (caseOnly) await step(item, 'renaming ' + name);
  await step(item, name); item.name = name;
}
