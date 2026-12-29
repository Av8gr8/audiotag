// Reads and writes tags inside audio files, using TagLib compiled to WebAssembly.
import { TagLib } from './taglib.js';

let lib;
export function ready() {
  lib ??= (async () => {
    const r = await fetch(new URL('./taglib-web.wasm', import.meta.url));
    if (!r.ok) throw new Error('The tag engine did not load. Check your connection and reopen the app.');
    return TagLib.initialize({ wasmBinary: await r.arrayBuffer() });
  })().catch(e => { lib = null; throw e; });
  return lib;
}

export const AUDIO = /\.(mp3|m4a|m4b|mp4|aac|flac|wav|ogg|oga|opus|aif|aiff|wma)$/i;

// Files are often named wrongly, such as an M4B audiobook called .mp3, so look inside.
async function kindOf(file) {
  const h = await u8(file.slice(0, 12)); if (h.length < 12) return '';
  if (['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide'].includes(cc(h, 4))) return 'mp4';
  if (h[0] === 255 && (h[1] & 0xe0) === 0xe0 && (h[1] & 6)) return 'mp3';
  if (h[0] === 73 && h[1] === 68 && h[2] === 51) { const at = await id3Size(file), n = await u8(file.slice(at, at + 4)); return n[0] === 255 && (n[1] & 0xe0) === 0xe0 && (n[1] & 6) ? 'mp3' : ''; }
  return '';
}
const mp4Name = n => /\.(m4a|m4b|mp4)$/i.test(n) ? n : n.replace(/\.[^.]*$/, '') + '.m4a';

// Names of the extra tags that have no standard slot. SERIES and SERIES-PART are the
// names Audiobookshelf reads; USERLABELS holds this app's own labels.
export const X = { labels: 'USERLABELS', series: 'SERIES', seriesPart: 'SERIES-PART', narrator: 'NARRATOR', description: 'DESCRIPTION' };
const KEYS = ['title', 'artist', 'album', 'albumArtist', 'date', 'genre', 'discNumber', 'composer', 'comment', 'trackNumber', 'totalTracks'];

// Above this size a file is edited in pieces, so a 1 GB audiobook never has to fit in memory.
export const cfg = { bigFile: 40e6, fullLimit: 300e6 };

const u8 = async b => new Uint8Array(await b.arrayBuffer());
const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const u64 = (b, o) => u32(b, o) * 4294967296 + u32(b, o + 4);
const put32 = (b, o, v) => { b[o] = v >>> 24; b[o + 1] = v >>> 16; b[o + 2] = v >>> 8; b[o + 3] = v; };
const cc = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

/* ---------- MP4 / M4A / M4B ---------- */
async function topAtoms(blob) {
  const out = [];
  for (let at = 0; at + 8 <= blob.size;) {
    const h = await u8(blob.slice(at, at + 16));
    let size = u32(h, 0);
    const type = cc(h, 4);
    if (size === 1) size = u64(h, 8); else if (size === 0) size = blob.size - at;
    if (size < 8 || at + size > blob.size) {
      // Audio that ends early: an unfinished download. Keep what is there; its header still states the full length.
      if (type === 'mdat' && size >= 8) out.push({ type, at, size: blob.size - at, cut: true });
      // Anything else here is leftovers after the real content, such as an old MP3 tag. Carry it along untouched.
      else if (out.some(a => a.type === 'moov')) out.push({ type: 'extra', at, size: blob.size - at });
      else throw new Error('This file looks damaged, so it was left alone.');
      break;
    }
    out.push({ type, at, size });
    at += size;
  }
  return out;
}
async function mp4Mini(file) {
  const atoms = await topAtoms(file);
  if (!atoms.some(a => a.type === 'moov')) throw new Error('This file looks damaged, so it was left alone.');
  const stub = new Uint8Array(16); put32(stub, 0, 16); stub.set([109, 100, 97, 116], 4);
  return { atoms, blob: new File(atoms.filter(a => a.type !== 'extra').map(a => a.type === 'mdat' ? stub : file.slice(a.at, a.at + a.size)), mp4Name(file.name)) };
}
function offsetTables(b, from, to, out = []) {
  for (let at = from; at + 8 <= to;) {
    let size = u32(b, at), head = 8; const t = cc(b, at + 4);
    if (size === 1) { size = u64(b, at + 8); head = 16; }
    if (size < 8) break;
    if (['moov', 'trak', 'mdia', 'minf', 'stbl'].includes(t)) offsetTables(b, at + head, at + size, out);
    else if (t === 'stco' || t === 'co64') out.push({ w: t === 'stco' ? 4 : 8, n: u32(b, at + head + 4), at: at + head + 8 });
    at += size;
  }
  return out;
}
async function mp4Rebuild(file, atoms, edited) {
  if (atoms.some(a => a.type === 'moof')) throw new Error('This kind of streamed MP4 cannot be edited safely.');
  const eb = new Blob([edited]), now = await topAtoms(eb);
  const oldData = atoms.filter(a => a.type === 'mdat');
  let k = 0, at = 0; const parts = [], moves = [];
  let moov;
  for (const a of now) {
    if (a.type === 'mdat') {
      const o = oldData[k++];
      moves.push({ from: o.at, to: o.cut ? Infinity : o.at + o.size, delta: at - o.at });
      parts.push(file.slice(o.at, o.at + o.size)); at += o.size;
    } else {
      const bytes = edited.slice(a.at, a.at + a.size);
      if (a.type === 'moov') moov = bytes;
      parts.push(bytes); at += a.size;
    }
  }
  for (const x of atoms) if (x.type === 'extra') { parts.push(file.slice(x.at, x.at + x.size)); at += x.size; }
  if (k !== oldData.length) throw new Error('The audio could not be matched up, so nothing was changed.');
  // Point every chunk at its new position, starting from the original numbers.
  const om = atoms.find(a => a.type === 'moov'), old = await u8(file.slice(om.at, om.at + om.size));
  const A = offsetTables(old, 0, old.length), B = offsetTables(moov, 0, moov.length);
  if (A.length !== B.length) throw new Error('The audio could not be matched up, so nothing was changed.');
  const probes = [];
  A.forEach((t, i) => {
    const n = B[i]; if (n.n !== t.n || n.w !== t.w) throw new Error('The audio could not be matched up, so nothing was changed.');
    for (let j = 0; j < t.n; j++) {
      const v = t.w === 4 ? u32(old, t.at + j * 4) : u64(old, t.at + j * 8);
      const m = moves.find(m => v >= m.from && v < m.to), nv = v + (m ? m.delta : 0);
      if (t.w === 4) { if (nv > 4294967295) throw new Error('This file is too large to edit.'); put32(moov, n.at + j * 4, nv); }
      else { put32(moov, n.at + j * 8, Math.floor(nv / 4294967296)); put32(moov, n.at + j * 8 + 4, nv % 4294967296); }
      if (m && (j === 0 || j === t.n - 1)) probes.push([v, nv]);
    }
  });
  const out = new Blob(parts);
  for (const [a, b] of probes) if (!same(await u8(file.slice(a, a + 32)), await u8(out.slice(b, b + 32)))) throw new Error('The audio check failed, so nothing was changed.');
  return out;
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/* ---------- MP3 ---------- */
async function id3Size(blob) {
  const h = await u8(blob.slice(0, 10));
  if (h[0] !== 73 || h[1] !== 68 || h[2] !== 51) return 0;
  return 10 + ((h[6] & 127) << 21 | (h[7] & 127) << 14 | (h[8] & 127) << 7 | (h[9] & 127)) + (h[5] & 16 ? 10 : 0);
}
const HEAD = 262144;
async function mp3Mini(file) {
  const id3 = await id3Size(file), headEnd = id3 + HEAD;
  let tail = 65536;
  for (const back of [32, 160]) {
    const f = await u8(file.slice(file.size - back, file.size - back + 32));
    if (String.fromCharCode(...f.slice(0, 8)) === 'APETAGEX') tail = Math.max(tail, back + 64 + (f[12] | f[13] << 8 | f[14] << 16 | f[15] << 24));
  }
  if (headEnd + tail >= file.size) return null;
  return { id3, headEnd, tail, blob: new File([file.slice(0, headEnd), file.slice(file.size - tail)], file.name) };
}
async function mp3Rebuild(file, m, edited) {
  const eb = new Blob([edited]), cut = await id3Size(eb) + HEAD;
  if (!same(await u8(eb.slice(cut - HEAD, cut)), await u8(file.slice(m.id3, m.headEnd)))) throw new Error('The audio check failed, so nothing was changed.');
  return new Blob([edited.slice(0, cut), file.slice(m.headEnd, file.size - m.tail), edited.slice(cut)]);
}

/* ---------- reading ---------- */
function collect(a) {
  const p = a.properties(), up = {};
  for (const k in p) up[k.toUpperCase()] = p[k];
  const t = {};
  for (const k of KEYS) t[k] = (p[k] || []).filter(Boolean);
  for (const k in X) t[k] = (up[X[k]] || []).filter(Boolean);
  if (!t.composer.length) t.composer = t.narrator;
  if (!t.comment.length) t.comment = t.description;
  const m = /^(\d+)\s*\/\s*(\d+)/.exec(t.trackNumber[0] || '');
  if (m) { t.trackNumber = [m[1]]; if (!t.totalTracks.length) t.totalTracks = [m[2]]; }
  const pics = a.getPictures(), pic = pics.find(x => x.type === 'FrontCover') || pics[0];
  const q = a.audioProperties() || {};
  return {
    tags: t, cover: pic && pic.data.length ? new Blob([pic.data], { type: /^image\//.test(pic.mimeType) ? pic.mimeType : 'image/jpeg' }) : null,
    dur: q.duration || 0, rate: q.bitrate || 0,
  };
}
export async function read(file) {
  const t = await ready();
  let mini = null;
  if (await kindOf(file) === 'mp4') try { mini = await mp4Mini(file); } catch {}
  const a = await t.open(mini ? mini.blob : file);
  try { return { ...collect(a), cut: !!mini?.atoms.some(x => x.cut) }; } finally { a.dispose(); }
}

/* ---------- writing ----------
   edit = { set: { title: ['…'], labels: […] }, cover: undefined (keep) | null (remove) | { data, mime } }
   Returns a new Blob. The original file is never touched here. */
export async function build(file, edit) {
  const kind = await kindOf(file), big = file.size > cfg.bigFile, whole = file.size <= cfg.fullLimit;
  // Small files are edited whole, big ones in pieces. If one way does not suit a file, try the other.
  const ways = [...(kind && big ? [kind] : []), ...(whole ? ['full'] : []), ...(kind === 'mp4' && !big ? [kind] : [])];
  let err;
  for (const w of ways) try { return await make(file, edit, w); } catch (x) { console.warn('Could not edit this way:', w, x); err ??= x; }
  throw err ? plain(err) : new Error('This file is unusual and too large to edit safely on a phone. It was not changed.');
}
function plain(x) {
  if (x?.name !== 'TagLibError') return x;
  const say = { INVALID_FORMAT: 'This file is damaged, or is not really an audio file. It was not changed.', AMBIGUOUS_FORMAT: 'This file is damaged, or is not really an audio file. It was not changed.', OUT_OF_MEMORY: 'The phone ran out of memory for this file. Close other apps and try again.', UNSUPPORTED_OPERATION: 'This file type cannot store that change.' }[x.code];
  return new Error(say || 'This file could not be edited, so it was not changed.', { cause: x });
}
async function make(file, edit, kind) {
  const t = await ready();
  let mini = null;
  if (kind === 'mp4') mini = await mp4Mini(file);
  else if (kind === 'mp3') { mini = await mp3Mini(file); if (!mini) kind = 'full'; }

  const a = await t.open(mini ? mini.blob : file, { partial: false });
  let bytes, before;
  try {
    if (kind === 'full') before = await sum(a);
    const props = {}, set = { ...edit.set };
    if ('trackNumber' in set || 'totalTracks' in set) {
      const cur = collect(a).tags;
      const n = parseInt((set.trackNumber ?? cur.trackNumber)[0]), tot = parseInt((set.totalTracks ?? cur.totalTracks)[0]);
      delete set.trackNumber; delete set.totalTracks;
      a.setProperties({ trackNumber: [], totalTracks: [] });
      if (n) a.tag().setTrack(n, tot || 0);
    }
    for (const k in set) props[X[k] || k] = set[k];
    const res = a.setProperties(props), lost = (Array.isArray(res) ? res : res?.notStored || res?.unstored || []).filter(k => (props[k] || []).length);
    if (lost.length) throw new Error('This file type cannot store: ' + lost.join(', ').toLowerCase() + '.');
    if (edit.cover !== undefined) {
      const old = a.getPictures(), rest = old.some(p => p.type === 'FrontCover') ? old.filter(p => p.type !== 'FrontCover') : [];
      a.setPictures(edit.cover ? [{ type: 'FrontCover', mimeType: edit.cover.mime, data: edit.cover.data, description: '' }, ...rest] : rest);
    }
    a.save();
    bytes = a.getFileBuffer();
  } finally { a.dispose(); }

  let out;
  if (kind === 'mp4') out = await mp4Rebuild(file, mini.atoms, bytes);
  else if (kind === 'mp3') out = await mp3Rebuild(file, mini, bytes);
  else {
    const b = await t.open(new File([bytes], file.name), { partial: false });
    try { const after = await sum(b); if (before && after && before !== after) throw new Error('The audio check failed, so nothing was changed.'); }
    finally { b.dispose(); }
    out = new Blob([bytes]);
  }
  return new File([out], file.name);
}
async function sum(a) { try { const c = await a.mediaChecksum(); return c.source === 'audio-payload' ? c.hex : null; } catch { return null; } }
