import * as engine from './engine.js';
import * as store from './store.js';
import * as lookup from './lookup.js';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const e = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PATHS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4', more: 'M12 5h.01M12 12h.01M12 19h.01', close: 'M6 6l12 12M18 6 6 18',
  check: 'M5 12.5l5 5L19 7', edit: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4', label: 'M3 12V4h8l10 10-8 8zM7.5 8.5h.01', globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  rename: 'M4 7V5h12v2M10 5v14M8 19h4M19 9v10', down: 'M6 9l6 6 6-6', next: 'M9 6l6 6-6 6', folder: 'M3 6h6l2 2h10v11H3z', sort: 'M7 4v16M4 17l3 3 3-3M17 20V4M14 7l3-3 3 3', select: 'M4 4h16v16H4zM8 12l3 3 5-6', refresh: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6', save: 'M12 4v11M7 11l5 5 5-5M5 20h14', order: 'M4 6h.01M4 12h.01M4 18h.01M9 6h11M9 12h11M9 18h11',
};
const ic = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[n]}"/></svg>`;
const one = (n, w, many) => n + ' ' + (n === 1 ? w : many || w + 's');
const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;
const pref = { get(k, d) { try { return JSON.parse(localStorage.getItem('ln-' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('ln-' + k, JSON.stringify(v)); } catch {} } };
const embedded = window.self !== window.top;
const COLORS = ['#c8452f', '#dba520', '#2f9e63', '#3b7fb8', '#9a5a86', '#8d6a43'];
const SLEEVES = ['#6b7446', '#a8864a', '#24406b', '#7c4a32', '#4d6b5a', '#8a7f55'];
const hash = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

/* ---------- state ---------- */
const S = { items: new Map(), mode: pref.get('mode', 'music'), filter: 'all', sort: pref.get('sort', 'title'), q: '', sel: null, root: null, scanning: false, screen: 'start' };
let seq = 0;
const labelColors = pref.get('labels', {}), kinds = pref.get('kinds', {});
// Labels made with the first version's colours move to the matching new ones.
{ const old = ['#ff5a4e', '#ffb000', '#12a87b', '#1fa3e0', '#e0559f', '#8a6b4f']; for (const l in labelColors) { const n = old.indexOf(labelColors[l]); if (n >= 0) labelColors[l] = COLORS[n]; } }
const first = (i, k) => i.tags[k]?.[0] || '', joined = (i, k) => (i.tags[k] || []).join('; ');
const isBook = i => kinds[store.pathOf(i)] ? kinds[store.pathOf(i)] === 'book' : /\.m4b$/i.test(i.name) || /audio ?book|spoken/i.test(joined(i, 'genre')) || /audio ?books?/i.test(i.dir);
const colorOf = l => labelColors[l] ??= (() => { const used = Object.values(labelColors); const c = COLORS.find(c => !used.includes(c)) || COLORS[hash(l) % COLORS.length]; setTimeout(() => pref.set('labels', labelColors)); return c; })();
const allLabels = () => { const n = {}; for (const i of S.items.values()) for (const l of i.tags.labels) n[l] = (n[l] || 0) + 1; for (const l in labelColors) n[l] ??= 0; return Object.entries(n).sort((a, b) => natural(a[0], b[0])); };

// A row is one song, or one audiobook made of one or more files.
function units() {
  const out = [];
  if (S.mode === 'music') { for (const i of S.items.values()) if (!isBook(i)) out.push({ id: 'i' + i.id, items: [i] }); return out; }
  const by = new Map();
  for (const i of S.items.values()) if (isBook(i)) {
    const al = first(i, 'album'), k = i.dir + '|' + (al || (i.dir && !/(^|\/)audio ?books?$/i.test(i.dir) ? '' : i.name));
    if (!by.has(k)) by.set(k, { id: 'b' + i.id, items: [] }); by.get(k).items.push(i);
  }
  for (const u of by.values()) { u.items.sort((a, b) => (+first(a, 'trackNumber') || 0) - (+first(b, 'trackNumber') || 0) || natural(a.name, b.name)); out.push(u); }
  return out;
}
function face(u) {
  const i = u.items[0], bare = i.name.replace(/\.[^.]+$/, '');
  const cover = u.items.find(x => x.thumb)?.thumb;
  const labels = [...new Set(u.items.flatMap(x => x.tags.labels))];
  if (S.mode === 'book') {
    const n = first(i, 'composer'), a = joined(i, 'artist');
    return { title: first(i, 'album') || (u.items.length > 1 ? i.dir.split('/').pop() : bare), who: a || 'No author', whoMiss: !a, extra: [n && 'read by ' + n, u.items.length > 1 && one(u.items.length, 'file')].filter(Boolean).join(', '), cover, labels, miss: !first(i, 'album') || !a || !cover };
  }
  const t = first(i, 'title'), a = joined(i, 'artist'), al = first(i, 'album');
  return { title: t || bare, who: a || 'No artist', whoMiss: !a, extra: al, cover, labels, miss: !t || !a || !al || !cover };
}
const SORTS = { title: 'Title', artist: 'Artist or author', album: 'Album or series', file: 'File name', recent: 'Recently changed' };
function visible() {
  let r = units().map(u => ({ u, f: face(u) }));
  const total = r.length, need = r.filter(x => x.f.miss).length;
  if (S.filter === 'need') r = r.filter(x => x.f.miss);
  else if (S.filter.startsWith('l:')) r = r.filter(x => x.f.labels.includes(S.filter.slice(2)));
  if (S.q) { const w = lookup.norm(S.q).split(' '); r = r.filter(x => { x.h = lookup.norm(x.u.items.map(i => [i.name, joined(i, 'title'), joined(i, 'artist'), joined(i, 'album'), joined(i, 'composer'), joined(i, 'series'), joined(i, 'genre'), joined(i, 'labels')].join(' ')).join(' ').replace(/[()[\]]/g, ' ')); return w.every(t => x.h.includes(t)); }); }
  const num = i => (+first(i, 'discNumber') || 1) * 1000 + (+first(i, 'trackNumber') || 0);
  const key = { title: x => x.f.title, artist: x => joined(x.u.items[0], 'artist') || '\uffff', album: x => (S.mode === 'book' ? first(x.u.items[0], 'series') : x.f.extra) || '\uffff', file: x => store.pathOf(x.u.items[0]) }[S.sort];
  r.sort(S.sort === 'recent' ? (a, b) => b.u.items[0].mtime - a.u.items[0].mtime : (a, b) => natural(key(a), key(b)) || (S.sort === 'album' ? (S.mode === 'book' ? natural(first(a.u.items[0], 'seriesPart'), first(b.u.items[0], 'seriesPart')) : num(a.u.items[0]) - num(b.u.items[0])) : 0) || natural(a.f.title, b.f.title));
  return { r, total, need };
}

/* ---------- main screen ---------- */
const seed = i => first(i, 'album') || i.name;
const sleeve = (seed, book) => `<div class="sleeve${book ? ' book' : ''}" style="--c:${SLEEVES[hash(seed || '') % SLEEVES.length]}"></div>`;
const art = (src, seed, book, extra = '') => `<div class="art">${src ? `<img src="${e(src)}" alt="" loading="lazy">` : sleeve(seed, book)}${extra}</div>`;
let view = [];
function render() {
  if (S.screen !== 'library') return renderStart();
  const top = $('#top'), sel = S.sel;
  if (!$('#q') || !!sel !== (top.dataset.sel === '1')) {
    top.dataset.sel = sel ? '1' : '';
    top.innerHTML = sel
      ? `<div><div class="head"><button class="ico" data-do="unselect" aria-label="Stop selecting">${ic('close')}</button><h1 id="count" style="font-size:21px"></h1><button data-do="all" class="text" >Select all</button></div>`
      : `<div><div class="head"><h1>AudioTag</h1><button class="ico" data-do="select" aria-label="Select several">${ic('select')}</button><button class="ico" data-do="menu" aria-label="Menu">${ic('more')}</button></div>`;
    top.firstChild.insertAdjacentHTML('beforeend', `<label class="find">${ic('search')}<input id="q" type="search" enterkeyhint="search" autocomplete="off" aria-label="Search" value="${e(S.q)}"></label><div class="tabs" role="tablist"><button role="tab" data-mode="music">Music</button><button role="tab" data-mode="book">Audiobooks</button></div>`);
    $('#q').oninput = ev => { S.q = ev.target.value; list(); };
  }
  $('#q').placeholder = S.mode === 'book' ? 'Search audiobooks' : 'Search music';
  $$('[data-mode]').forEach(b => b.setAttribute('aria-selected', b.dataset.mode === S.mode));
  if (!$('#list')) $('#main').innerHTML = '<div class="chips" id="filters"></div><div class="scan" id="scan" hidden></div><div id="list"></div>';
  list();
}
function list() {
  if (S.screen !== 'library') return;
  if (S.filter.startsWith('l:') && !(S.filter.slice(2) in labelColors)) S.filter = 'all';
  const { r, total, need } = visible(); view = r;
  const count = {}; for (const u of units()) for (const l of new Set(u.items.flatMap(i => i.tags.labels))) count[l] = (count[l] || 0) + 1;
  const chip = (id, html, n) => `<button class="chip" data-filter="${e(id)}" aria-pressed="${S.filter === id}">${html} <b>${n}</b></button>`;
  const box = $('#filters'), x = box.scrollLeft;
  box.innerHTML = chip('all', 'All', total) + chip('need', 'Missing details', need) + allLabels().filter(([l]) => count[l] || S.filter === 'l:' + l).map(([l]) => chip('l:' + l, `<i class="dot" style="--c:${colorOf(l)}"></i>${e(l)}`, count[l] || 0)).join('');
  box.scrollLeft = x;
  const L = $('#list');
  if (!r.length) {
    L.style.height = ''; L.dataset.empty = '1';
    const book = S.mode === 'book';
    L.innerHTML = S.scanning && !total ? '' : `<div class="empty">${S.q ? `<h2>Nothing matches “${e(S.q)}”</h2><p>Check the spelling, or search for part of the name.</p>` : S.filter === 'need' ? '<h2>All tidy</h2><p>Everything here has its main details and a cover.</p>' : S.filter !== 'all' ? '<h2>Nothing with this label</h2><p>Open a file and tap the label to add it.</p>' : book ? '<h2>No audiobooks found</h2><p>M4B files and anything in a folder called Audiobooks show up here. For other files, open one under Music and switch it to Audiobook.</p>' : '<h2>No music found</h2><p>Choose a different folder from the menu.</p>'}</div>`;
  } else { if (L.dataset.empty) { L.innerHTML = ''; delete L.dataset.empty; } L.style.height = r.length * 80 + 'px'; paint(true); }
  bar();
}
function paint(force) {
  const L = $('#list'); if (!L || L.dataset.empty) return;
  const off = scrollY - L.offsetTop, a = Math.max(0, Math.floor(off / 80) - 6), b = Math.min(view.length, Math.ceil((off + innerHeight) / 80) + 6);
  if (!force && L._a === a && L._b === b) return; L._a = a; L._b = b;
  L.innerHTML = view.slice(a, b).map(({ u, f }, n) => {
    const on = S.sel?.has(u.id);
    const extra = (f.labels.length ? `<div class="stick">${f.labels.slice(0, 3).map(l => `<i style="--c:${colorOf(l)}"></i>`).join('')}</div>` : '') + (on ? `<div class="tick">${ic('check')}</div>` : '');
    return `<button class="row${on ? ' on' : ''}" data-row="${u.id}" style="top:${(a + n) * 80}px"${S.sel ? ` aria-pressed="${!!on}"` : ''}>${art(f.cover, seed(u.items[0]), S.mode === 'book', extra)}<div class="t"><strong>${e(f.title)}</strong><span class="s${f.whoMiss ? ' miss' : ''}">${e(f.who)}</span>${f.extra ? `<span class="s" style="font-size:14px">${e(f.extra)}</span>` : ''}</div></button>`;
  }).join('');
}
addEventListener('scroll', () => paint(), { passive: true }); addEventListener('resize', () => paint());
const chosen = () => units().filter(u => S.sel?.has(u.id)).flatMap(u => u.items);
function bar() {
  const b = $('#bar'); b.hidden = !S.sel; if (!S.sel) return;
  const n = S.sel.size; $('#count').textContent = n ? n + ' selected' : 'Tap to select';
  b.innerHTML = '<div>' + [['edit', 'edit', 'Edit'], ['labels', 'label', 'Label'], ['find', 'globe', 'Find details'], ['rename', 'rename', 'Rename']].map(([d, i, t]) => `<button data-do="${d}"${n ? '' : ' disabled'}>${ic(i)}${t}</button>`).join('') + '</div>';
}
function unselect() { S.sel = null; watcher?.destroy?.(); watcher = null; render(); }
let watcher;
function select(id) {
  if (!S.sel) { S.sel = new Set(); if (window.CloseWatcher) try { watcher = new CloseWatcher(); watcher.onclose = () => { watcher = null; if (S.sel) unselect(); }; } catch {} }
  if (id) S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id);
  render();
}
let hold, held;
$('#main').addEventListener('pointerdown', ev => { const r = ev.target.closest('.row'); held = false; clearTimeout(hold); if (r && !S.sel) hold = setTimeout(() => { held = true; navigator.vibrate?.(15); select(r.dataset.row); }, 450); });
for (const t of ['pointerup', 'pointercancel', 'pointermove']) addEventListener(t, ev => { if (t !== 'pointermove' || Math.abs(ev.movementY) > 3) clearTimeout(hold); }, { passive: true });
$('#main').addEventListener('contextmenu', ev => ev.target.closest('.row') && ev.preventDefault());

document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-row],[data-do],[data-mode],[data-filter]'); if (!t || t.closest('dialog')) return;
  if (t.dataset.row) { if (held) { held = false; return; } if (S.sel) return select(t.dataset.row); const u = units().find(u => u.id === t.dataset.row); return u && openEditor(u.items); }
  if (t.dataset.mode) { S.mode = t.dataset.mode; pref.set('mode', S.mode); S.filter = 'all'; if (S.sel) S.sel = new Set(); scrollTo(0, 0); return render(); }
  if (t.dataset.filter) { S.filter = t.dataset.filter; scrollTo(0, 0); return list(); }
  ({
    menu: openMenu, select: () => select(), unselect, all: () => { S.sel = S.sel.size === view.length ? new Set() : new Set(view.map(x => x.u.id)); render(); },
    edit: () => openEditor(chosen()), labels: () => openLabels(chosen()), rename: () => openRename(chosen()),
    find: () => S.sel.size === 1 ? openEditor(chosen(), { find: true }) : openBatchFind(units().filter(u => S.sel.has(u.id))),
    folder: chooseFolder, reopen: reopenFolder, files: () => $('#pickFiles').click(), samples: loadSamples,
  })[t.dataset.do]?.();
});

/* ---------- start screen ---------- */
const canFolder = 'showDirectoryPicker' in window && !embedded;
function renderStart(msg) {
  $('#bar').hidden = true;
  $('#top').innerHTML = '<div><div class="head"><h1>AudioTag</h1></div></div>';
  const btn = (d, t, two) => `<button class="btn${two ? ' two' : ''}" data-do="${d}">${t}</button>`;
  const known = S.root?.name;
  $('#main').innerHTML = `<div class="start"><div class="poster">${POSTER}</div>
  <h2>Tidy tags for your music and audiobooks</h2>
  ${msg ? `<p class="err">${e(msg)}</p>` : ''}
  ${known ? `<p>Your files are in ${e(known)}. Android asks you to confirm access each time.</p>${btn('reopen', 'Open ' + e(known))}${btn('folder', 'Choose another folder', 1)}`
    : canFolder ? `<p>Choose the folder that holds your files. Everything is read and saved on this phone.</p>${btn('folder', 'Choose folder')}${btn('samples', 'Try with sample files', 1)}<p class="fine">Pick a folder inside your storage, such as Music. Android does not allow the whole Download folder.</p>`
    : embedded ? `<p>This is a preview. Try everything with the sample files, or open a few of your own. Your originals are not changed here.</p>${btn('samples', 'Try with sample files')}${btn('files', 'Open files', 1)}`
    : `<p>This browser cannot save into your files, so you would get edited copies. To edit files where they are, open AudioTag in Chrome on Android or a computer.</p>${btn('files', 'Open files')}${btn('samples', 'Try with sample files', 1)}`}</div>`;
}
const POSTER = `<svg viewBox="0 0 520 300" aria-hidden="true"><g><circle cx="196" cy="96" r="88" fill="#1c1d17"/><circle cx="196" cy="96" r="70" fill="none" stroke="#fff" stroke-opacity=".18" stroke-width="2"/><circle cx="196" cy="96" r="56" fill="none" stroke="#fff" stroke-opacity=".18" stroke-width="2"/><circle cx="196" cy="96" r="30" fill="#dfb24e"/><circle cx="196" cy="96" r="5" fill="#1c1d17"/></g>
<rect x="92" y="88" width="208" height="212" fill="#f6efdc"/><path d="M92 300V214L300 118V300Z" fill="#dfb24e"/><circle cx="150" cy="146" r="28" fill="#0b2149"/>
<rect x="286" y="52" width="150" height="248" fill="#0b2149"/><rect x="286" y="52" width="16" height="248" fill="#1c1d17" fill-opacity=".22"/><rect x="326" y="92" width="84" height="12" fill="#f6efdc"/><rect x="326" y="114" width="56" height="12" fill="#f6efdc"/><path d="M302 300v-64c40-30 90 26 134-12v76Z" fill="#dfb24e"/>
<g><circle cx="282" cy="250" r="30" fill="#2f9e63" stroke="#f6efdc" stroke-width="5"/><circle cx="424" cy="66" r="24" fill="#dfb24e" stroke="#f6efdc" stroke-width="5"/><path d="M268 250l10 10 18-19" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;

/* ---------- loading files ---------- */
async function chooseFolder() {
  try { const d = await showDirectoryPicker({ id: 'audio', mode: 'readwrite', startIn: 'music' }); S.root = d; await store.put('kv', 'root', d); openFolder(); navigator.storage?.persist?.(); }
  catch (x) { if (x.name !== 'AbortError') toast('That folder could not be opened. Try one inside Music.'); }
}
async function reopenFolder() {
  try { if (await S.root.requestPermission({ mode: 'readwrite' }) === 'granted') openFolder(); else renderStart('Android did not give access. Tap Open to try again.'); }
  catch { renderStart('That folder has moved or been deleted. Choose it again.'); }
}
let scanId = 0;
async function openFolder() {
  const me = ++scanId;
  clearItems(); S.screen = 'library'; S.scanning = true; S.sel = null; S.filter = 'all'; $('#top').innerHTML = ''; $('#main').innerHTML = ''; render();
  const found = [], seen = new Set(); let bad = 0, done = 0;
  const say = t => { const s = $('#scan'); if (s && me === scanId) { s.hidden = !t; s.textContent = t || ''; } };
  const redraw = throttle(() => me === scanId && list(), 500);
  try {
    say('Looking for audio files…');
    for await (const f of store.walk(S.root)) { if (me !== scanId) return; found.push({ id: ++seq, ...f }); if (found.length % 50 === 0) say(`Found ${found.length} files…`); }
    const fixed = await store.finishPending(found); if (fixed) toast(`Finished ${one(fixed, 'interrupted save')}.`);
    await engine.ready();
    const q = found.slice();
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let i; i = q.shift();) {
        if (me !== scanId) return;
        try { await load(i); S.items.set(i.id, i); seen.add(store.pathOf(i)); } catch { bad++; }
        done++; say(`Reading ${done} of ${found.length}`); redraw();
      }
    }));
  } catch (x) { if (me === scanId) { S.scanning = false; say(''); if (x.name === 'NotFoundError' || x.name === 'NotAllowedError') { S.screen = 'start'; return renderStart('That folder can no longer be opened. Choose it again.'); } toast(x.message); } }
  if (me !== scanId) return;
  S.scanning = false; say(bad ? `${one(bad, 'file')} could not be read and ${bad === 1 ? 'is' : 'are'} not shown.` : '');
  if (S.mode === 'music' && !units().length && S.items.size) S.mode = 'book';
  render();
  for (const k of await store.keys('songs') || []) if (!seen.has(k) && !bad) store.del('songs', k);
}
const throttle = (fn, ms) => { let t; return () => t ??= setTimeout(() => { t = null; fn(); }, ms); };
function clearItems() { for (const i of S.items.values()) i.thumb && URL.revokeObjectURL(i.thumb); S.items.clear(); }
async function load(i, fresh) {
  const file = await store.fileOf(i); i.size = file.size; i.mtime = file.lastModified;
  const path = store.pathOf(i); let c = !i.mem && !fresh && await store.get('songs', path);
  if (!c || c.v !== 2 || c.size !== i.size || c.mtime !== i.mtime) {
    const r = await engine.read(file);
    c = { v: 2, size: i.size, mtime: i.mtime, tags: r.tags, dur: r.dur, rate: r.rate, cut: r.cut, cover: !!r.cover, thumb: r.cover && await shrink(r.cover, 160, 'image/webp').catch(() => null) };
    if (!i.mem) store.put('songs', path, c);
  }
  if (i.thumb) URL.revokeObjectURL(i.thumb);
  Object.assign(i, { cut: c.cut, tags: c.tags, dur: c.dur, rate: c.rate, hasCover: c.cover, thumb: c.thumb ? URL.createObjectURL(c.thumb) : null });
  for (const l of i.tags.labels) colorOf(l);
}
async function shrink(blob, max, type = 'image/jpeg') {
  const b = await createImageBitmap(blob), k = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); const g = c.getContext('2d');
  if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
  g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, c.width, c.height); b.close();
  return new Promise((ok, no) => c.toBlob(x => x ? ok(x) : no(new Error('That picture could not be read.')), type, .88));
}
async function addMemory(files) {
  scanId++; clearItems(); S.root = null; S.screen = 'library'; S.sel = null; S.filter = 'all'; S.scanning = true; $('#top').innerHTML = ''; $('#main').innerHTML = ''; render();
  let bad = 0;
  for (const { file, dir } of files) { const i = { id: ++seq, dir: dir || '', name: file.name, mem: file }; try { await load(i); S.items.set(i.id, i); } catch { bad++; } }
  S.scanning = false; if (S.mode === 'music' && !units().length && S.items.size) S.mode = 'book';
  render(); if (bad) toast(`${one(bad, 'file')} could not be read.`);
}
$('#pickFiles').onchange = ev => { const f = [...ev.target.files].filter(f => engine.AUDIO.test(f.name)); ev.target.value = ''; f.length ? addMemory(f.map(file => ({ file }))) : toast('Those are not audio files this app can tag.'); };
async function loadSamples() {
  try { const d = await (await fetch('samples.json')).json(); await addMemory(d.map(s => ({ dir: s.dir, file: new File([Uint8Array.from(atob(s.data), c => c.charCodeAt(0))], s.name) }))); }
  catch { toast('The samples did not load. Check your connection.'); }
}

/* ---------- dialogs and messages ---------- */
function sheet({ title, body, foot = '', full, canClose }) {
  const d = document.createElement('dialog'); if (full) d.className = 'full';
  d.innerHTML = `<div class="dh"><h2>${e(title)}</h2><button class="ico" data-close aria-label="Close">${ic('close')}</button></div><div class="db">${body}</div>${foot ? `<div class="df">${foot}</div>` : ''}`;
  d.shut = async ok => { if (!ok && canClose && !await canClose()) return; d.close(); };
  d.addEventListener('cancel', ev => { if (ev.target === d) { ev.preventDefault(); d.shut(); } });
  d.addEventListener('close', ev => { if (ev.target === d) { d.remove(); toastTop(); } });
  d.addEventListener('click', ev => { if (ev.target.closest('[data-close]')) d.shut(); else if (ev.target === d && !full) { const r = d.getBoundingClientRect(); if (ev.clientY < r.top) d.shut(); } });
  const t = $('#toast'); if (t.matches(':popover-open')) t.hidePopover();
  document.body.append(d); d.showModal(); $('[data-close]', d).blur(); return d;
}
function ask(title, text, yes, bad) {
  return new Promise(ok => { let v = false; const d = sheet({ title, body: `<p class="note">${e(text)}</p>`, foot: `<button class="btn two" data-close>Cancel</button><button class="btn${bad ? ' bad' : ''}" id="yes">${e(yes)}</button>` }); $('#yes', d).onclick = () => { v = true; d.close(); }; d.addEventListener('close', () => ok(v)); });
}
let toastTimer;
function toast(text, act, fn) {
  const t = $('#toast'); t.innerHTML = `<span>${e(text)}</span>${act ? `<button>${e(act)}</button>` : ''}`;
  if (act) $('button', t).onclick = () => { t.hidePopover(); fn(); };
  t.hidePopover(); t.showPopover(); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.matches(':popover-open') && t.hidePopover(), act ? 9000 : 5000);
}
function toastTop() { const t = $('#toast'); if (t.matches(':popover-open')) { t.hidePopover(); t.showPopover(); } }
function progress(title, total) {
  let stop = false; const d = total > 1 ? sheet({ title, body: '<p class="note" id="pt"></p><div class="meter"><i></i></div>', foot: '<button class="btn two" id="stop">Stop</button>', canClose: () => { stop = true; return false; } }) : null;
  if (d) $('#stop', d).onclick = () => { stop = true; };
  return { step(n, name) { if (d) { $('#pt', d).textContent = `${n} of ${total}: ${name}`; $('.meter i', d).style.width = (n / total * 100) + '%'; } }, get stop() { return stop; }, end() { d?.close(); } };
}

// One place for the whole outcome, so a "saved" message never covers a "not saved" one.
function failed(word, list, done, undo) {
  const d = sheet({ title: `${one(list.length, 'file')} not ${word}`, body: (done ? `<p class="note">The other ${done === 1 ? 'file was' : done + ' files were'} ${word}.</p>` : '') + list.map(([n, why]) => `<div class="rn"><b>${e(n)}</b><s>${e(why)}</s></div>`).join(''), foot: (done ? '<button class="btn two" id="fu">Undo the rest</button>' : '') + '<button class="btn" data-close>OK</button>' });
  if (done) $('#fu', d).onclick = () => { d.close(); undo(); };
}

/* ---------- saving ---------- */
// jobs: [{ item, set, cover }]
async function save(jobs, word = 'Saved', quiet) {
  jobs = jobs.filter(j => Object.keys(j.set).length || j.cover !== undefined); if (!jobs.length) return true;
  const p = progress('Saving', jobs.length), undo = [], fails = []; let n = 0;
  for (const { item, set, cover } of jobs) {
    if (p.stop) break; p.step(++n, item.name);
    try {
      const file = await store.fileOf(item), back = { item, set: {} };
      for (const k in set) back.set[k] = item.tags[k] || [];
      if (cover !== undefined) { const old = (await engine.read(file)).cover; back.cover = old ? { data: new Uint8Array(await old.arrayBuffer()), mime: old.type } : null; }
      await store.write(item, await engine.build(file, { set, cover }));
      await load(item, true); undo.push(back);
    } catch (x) { console.error(x); fails.push({ item, why: x.message }); }
  }
  p.end(); list();
  if (fails.length) failed('saved', fails.map(f => [f.item.name, f.why]), undo.length, () => save(undo, 'Restored', false));
  else if (undo.length && !quiet) toast(`${word} ${one(undo.length, 'file')}.`, 'Undo', () => save(undo, 'Restored', false));
  return !fails.length;
}

/* ---------- editor ---------- */
const F = {
  music: { main: [['title', 'Title'], ['artist', 'Artist'], ['album', 'Album'], [['trackNumber', 'Track'], ['totalTracks', 'Out of']], [['date', 'Year'], ['genre', 'Genre']]], more: [['albumArtist', 'Album artist'], ['composer', 'Composer'], ['discNumber', 'Disc'], ['comment', 'Comment']] },
  book: { main: [['album', 'Book title'], ['artist', 'Author'], ['composer', 'Narrator'], [['series', 'Series'], ['seriesPart', 'Book number']], [['date', 'Year'], ['genre', 'Genre']], ['comment', 'Description']], more: [['title', 'Chapter or part title'], [['trackNumber', 'Part'], ['totalTracks', 'Out of']]] },
};
const MULTI = ['artist', 'albumArtist', 'genre', 'composer'], NUM = ['trackNumber', 'totalTracks', 'discNumber'], SUGGEST = ['artist', 'album', 'albumArtist', 'genre', 'composer', 'series'];
const toList = (k, v) => { v = v.trim(); return !v ? [] : MULTI.includes(k) ? v.split(/\s*;\s*/).filter(Boolean) : [v]; };
// Audiobook players look in more than one place for these.
function spread(set, book) { if (!book) return set; const s = { ...set }; if (s.artist) s.albumArtist = s.artist; if (s.composer) s.narrator = s.composer; if (s.comment) s.description = s.comment; return s; }

function openEditor(items, opt = {}) {
  if (!items.length) return;
  let book = isBook(items[0]); const single = items.length === 1, it = items[0];
  const st = {}, orig = {}; let cover, coverUrl, labels = {}, perItem = null, saving = false;
  const allF = () => [...F[book ? 'book' : 'music'].main, ...F[book ? 'book' : 'music'].more].flatMap(x => Array.isArray(x[0]) ? x : [x]);
  for (const k of new Set([...F.music.main, ...F.music.more, ...F.book.main].flatMap(x => Array.isArray(x[0]) ? x.map(y => y[0]) : [x[0]]))) {
    const vals = [...new Set(items.map(i => joined(i, k)))]; orig[k] = { v: vals.length === 1 ? vals[0] : '', mixed: vals.length > 1, n: vals.length }; st[k] = null;
  }
  const lab0 = l => { const n = items.filter(i => i.tags.labels.includes(l)).length; return n === 0 ? 'false' : n === items.length ? 'true' : 'mixed'; };
  const dirty = () => Object.values(st).some(v => v !== null) || cover !== undefined || Object.keys(labels).length || perItem;
  const field = ([k, name]) => {
    const o = orig[k], v = st[k] ?? o.v, ch = st[k] !== null;
    const ph = o.mixed && !ch ? `${o.n} different ${o.n === 1 ? 'value' : 'values'}, kept as they are` : '';
    const at = `data-k="${k}" aria-label="${name}" placeholder="${ph}" autocomplete="off"`;
    return `<label class="f${ch ? ' new' : ''}" data-f="${k}"><span>${name}</span>${k === 'comment' ? `<textarea ${at}>${e(v)}</textarea>` : `<input ${at} value="${e(v)}"${NUM.includes(k) ? ' inputmode="numeric"' : k === 'date' ? ' inputmode="numeric" maxlength="10"' : ''}${SUGGEST.includes(k) ? ` list="dl-${k}"` : ''} enterkeyhint="next">`}<div class="was" ${ch ? '' : 'hidden'}><span>${was(k)}</span><button type="button" data-undo="${k}">Put back</button></div></label>`;
  };
  const was = k => orig[k].mixed ? 'Will be the same in every file' : orig[k].v ? 'Was ' + e(orig[k].v) : 'Was empty';
  const rows = fs => fs.filter(f => single || !(book && (f[0] === 'title' || Array.isArray(f[0]) && f[0][0] === 'trackNumber')) && (single || f[0] !== 'title' || !book)).map(f => Array.isArray(f[0]) ? `<div class="pair">${f.map(field).join('')}</div>` : field(f)).join('');
  const lists = SUGGEST.map(k => `<datalist id="dl-${k}">${[...new Set([...S.items.values()].map(i => joined(i, k)))].filter(Boolean).sort(natural).slice(0, 200).map(v => `<option value="${e(v)}">`).join('')}</datalist>`).join('');
  const d = sheet({
    title: single ? 'Edit' : book && new Set(items.map(i => first(i, 'album'))).size === 1 ? `Edit book, ${items.length} files` : `Edit ${items.length} files`, full: true, body: '', foot: '<button class="btn" id="save" disabled>Save</button>',
    canClose: async () => !dirty() || saving || await ask('Discard your changes?', 'The changes on this screen have not been saved.', 'Discard', true),
  });
  const body = $('.db', d);
  const shown = () => cover === null ? null : coverUrl || items.find(i => i.thumb)?.thumb;
  const drawArt = () => {
    const mixed = cover === undefined && !single && new Set(items.map(i => i.hasCover ? first(i, 'album') : '')).size > 1;
    $('#cv', d).innerHTML = `${art(shown(), seed(it), book)}<div class="acts"><button class="text" data-a="cover">${shown() ? 'Change cover' : 'Add cover'}</button>${shown() ? '<button class="text" data-a="nocover">Remove cover</button>' : ''}${cover !== undefined ? '<button class="text" data-a="oldcover">Put back</button>' : ''}<div class="file">${single ? e(it.name) : mixed ? 'Covers differ. A new one replaces them all.' : e(items[0].dir)}</div></div>`;
  };
  const drawLabels = () => { const all = allLabels(); $('#lb', d).innerHTML = all.map(([l]) => `<button class="chip" data-l="${e(l)}" aria-pressed="${labels[l] === undefined ? lab0(l) : labels[l]}"><i class="dot" style="--c:${colorOf(l)}"></i>${e(l)}</button>`).join('') || '<p class="note">Labels are your own tags, such as Road trip or To finish.</p>'; };
  const check = () => { const n = dirty(); $('#save', d).disabled = !n; };
  const draw = () => {
    const blanks = (book ? ['album', 'artist'] : ['title', 'artist']).some(k => items.some(i => !first(i, k))) || (!single && !book);
    const f = F[book ? 'book' : 'music'];
    body.innerHTML = `<div class="hero" id="cv"></div>
    <div class="seg" role="group" aria-label="Type"><button data-a="music" aria-pressed="${!book}">Music</button><button data-a="book" aria-pressed="${book}">Audiobook</button></div>
    <div class="help">${single || book ? `<button class="btn two" data-a="find">${ic('globe')}Find details</button>` : `<button class="btn two" data-a="number">${ic('order')}Number tracks</button>`}${!single && book ? `<button class="btn two" data-a="number">${ic('order')}Number parts</button>` : ''}${blanks ? `<button class="btn two" data-a="fromname">${ic('rename')}${book && it.dir ? 'Use folder name' : 'Use file name'}</button>` : ''}</div>
    ${perItem ? `<p class="note" style="margin:-8px 0 16px">${e(perItem.say)} <button class="text" data-a="noper">Put back</button></p>` : ''}
    ${rows(f.main)}
    ${rows(f.more) ? `<details ${f.more.flat(2).some(k => st[k] != null) ? 'open' : ''}><summary>More details ${ic('down')}</summary>${rows(f.more)}</details>` : ''}
    <h3 class="sec">Labels</h3><div class="wrap" id="lb"></div><form class="add"><input id="nl" aria-label="New label" placeholder="New label" maxlength="40" autocomplete="off" enterkeyhint="done"><button class="btn two">Add</button></form>
    ${single ? `<h3 class="sec">File</h3><p class="note" style="overflow-wrap:anywhere">${e([it.name.split('.').pop().toUpperCase(), it.dur && time(it.dur), it.rate && it.rate + ' kbps', size(it.size), it.dir && 'in ' + it.dir].filter(Boolean).join(', '))}</p>${it.cut ? '<p class="note err" style="margin-top:8px">The audio in this file stops early. It may be an unfinished download. You can still edit its details.</p>' : ''}<button class="text" data-a="rename">Rename file</button>`
      : `<details class="files"><summary>${items.length} files ${ic('down')}</summary>${items.map(i => `<button data-open="${i.id}"><span>${e(i.name)}</span>${ic('next')}</button>`).join('')}</details>`}${lists}`;
    drawArt(); drawLabels(); check();
    $('form', body).onsubmit = ev => { ev.preventDefault(); const v = $('#nl', d).value.trim().replace(/;/g, ','); if (!v) return; const ex = allLabels().find(([l]) => l.toLowerCase() === v.toLowerCase())?.[0] || v; colorOf(ex); labels[ex] = 'true'; $('#nl', d).value = ''; drawLabels(); check(); };
  };
  const setField = (k, v) => { st[k] = !orig[k].mixed && v === orig[k].v ? null : v; };
  body.addEventListener('input', ev => {
    const k = ev.target.dataset.k; if (!k) return; setField(k, ev.target.value);
    const f = ev.target.closest('.f'); f.classList.toggle('new', st[k] !== null); $('.was', f).hidden = st[k] === null; check();
  });
  body.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.matches('input[data-k]')) { const a = $$('[data-k]', body), n = a[a.indexOf(ev.target) + 1]; n && n.offsetParent ? n.focus() : ev.target.blur(); } });
  const guess = i => fromName(i, book);
  body.addEventListener('click', async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.undo) { ev.preventDefault(); st[b.dataset.undo] = null; const f = b.closest('.f'); f.outerHTML = field(allF().find(x => x[0] === b.dataset.undo)); return check(); }
    if (b.dataset.l !== undefined && b.dataset.l) { const l = b.dataset.l, cur = labels[l] ?? lab0(l); const nx = cur === 'true' ? 'false' : 'true'; if (nx === lab0(l)) delete labels[l]; else labels[l] = nx; drawLabels(); return check(); }
    if (b.dataset.open) { const i = S.items.get(+b.dataset.open); if (dirty() && !await ask('Discard your changes?', 'The changes on this screen have not been saved.', 'Discard', true)) return; d.close(); return openEditor([i]); }
    const a = b.dataset.a; if (!a) return;
    if (a === 'music' || a === 'book') { const nb = a === 'book'; if (nb === book) return; book = nb; for (const i of items) kinds[store.pathOf(i)] = a; pref.set('kinds', kinds); if (nb && !orig.genre.v) st.genre = 'Audiobook'; if (!nb && /^audiobook$/i.test(st.genre ?? orig.genre.v)) setField('genre', ''); draw(); list(); }
    if (a === 'cover') { const f = await pickImage(); if (f) try { await useCover(f); } catch { toast('That picture could not be read.'); } }
    if (a === 'nocover') { cover = items.some(i => i.hasCover) ? null : undefined; coverUrl = null; drawArt(); check(); }
    if (a === 'oldcover') { cover = undefined; coverUrl = null; drawArt(); check(); }
    if (a === 'rename') { if (dirty()) return toast('Save your changes first, then rename.'); d.close(); openRename(items); }
    if (a === 'find') openFind({ book, title: st.title ?? orig.title.v, artist: st.artist ?? orig.artist.v, album: st.album ?? orig.album.v, dur: single ? it.dur : 0, guess: guess(it) }, useResult);
    if (a === 'fromname') {
      if (single) { const g = guess(it); for (const k in g) if (g[k] && !(st[k] ?? orig[k].v)) setField(k, g[k]); draw(); }
      else { const m = new Map(); for (const i of items) { const g = guess(i), s = {}; for (const k in g) if (g[k] && !first(i, k)) s[k] = toList(k, g[k]); if (book && s.artist) s.albumArtist = s.artist; if (Object.keys(s).length) m.set(i, s); } if (!m.size) return toast('No blanks to fill from the file names.'); perItem = merge(perItem, { m, say: `Blanks in ${one(m.size, 'file')} will be filled from the ${book ? 'folder' : 'file'} names.` }); draw(); }
    }
    if (a === 'number') { const s = items.slice().sort((x, y) => natural(store.pathOf(x), store.pathOf(y))); perItem = merge(perItem, { m: new Map(s.map((i, n) => [i, { trackNumber: [String(n + 1)], totalTracks: [String(s.length)] }])), say: `Files will be numbered 1 to ${s.length}, in file name order.` }); draw(); }
    if (a === 'noper') { perItem = null; draw(); }
  });
  async function useCover(blob) { const j = await shrink(blob, 1000); cover = { data: new Uint8Array(await j.arrayBuffer()), mime: 'image/jpeg' }; coverUrl && URL.revokeObjectURL(coverUrl); coverUrl = URL.createObjectURL(j); drawArt(); check(); }
  async function useResult(c) {
    for (const k of ['title', 'artist', 'album', 'albumArtist', 'trackNumber', 'totalTracks', 'discNumber', 'date', 'genre']) if (c[k] && orig[k] && (single || !['title', 'trackNumber', 'totalTracks'].includes(k)) && !(k === 'genre' && (st.genre ?? orig.genre.v))) setField(k, c[k]);
    draw(); body.scrollTop = 0; toast('Details filled in. Check them, then save.');
    if (c.covers.length) { const b = await lookup.image(c.covers); if (b && d.open) try { await useCover(b); } catch {} else if (d.open && !shown()) toast('Details filled in, but no cover was found.'); }
  }
  $('#save', d).onclick = async () => {
    const set = {}; for (const [k] of allF()) if (st[k] !== null) set[k] = NUM.includes(k) ? (parseInt(st[k]) ? [String(parseInt(st[k]))] : []) : toList(k, st[k]);
    const jobs = items.map(i => { const s = spread({ ...(perItem?.m.get(i) || {}), ...set }, book); const ls = new Set(i.tags.labels); let ch; for (const l in labels) { const on = labels[l] === 'true'; if (on !== ls.has(l)) { ch = 1; on ? ls.add(l) : ls.delete(l); } } if (ch) s.labels = [...ls]; return { item: i, set: s, cover }; });
    saving = true; const b = $('#save', d); b.disabled = true; b.textContent = 'Saving…'; const ok = await save(jobs); saving = false;
    if (ok) { d.close(); if (S.sel) unselect(); } else { b.textContent = 'Save'; b.disabled = false; }
  };
  d.addEventListener('close', () => coverUrl && URL.revokeObjectURL(coverUrl));
  draw(); if (opt.find) $('[data-a=find]', d)?.click();
}
function merge(a, b) { if (!a) return b; const m = new Map(a.m); for (const [i, s] of b.m) m.set(i, { ...m.get(i), ...s }); return { m, say: a.say.includes(b.say) ? a.say : a.say + ' ' + b.say }; }
const time = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? `${h} h ${m} min` : `${m}:${String(s % 60).padStart(2, '0')}`; };
const size = b => b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
function pickImage() { return new Promise(ok => { const p = $('#pickImage'); p.value = ''; p.onchange = () => ok(p.files[0]); p.oncancel = () => ok(null); p.click(); }); }

// "03 - Artist - Title.mp3" → its parts. For books the folders usually name the author and the book.
function fromName(i, book) {
  let s = i.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim(); const g = {};
  const m = /^(\d{1,3})(?:\s*[.\-)]\s*|\s+)(.+)$/.exec(s); if (m) { g.trackNumber = String(+m[1]); s = m[2]; }
  const p = s.split(/\s+[-–—]\s+/).map(x => x.trim()).filter(Boolean);
  if (book) {
    const dirs = i.dir.split('/').filter(x => x && !/^audio ?books?$/i.test(x));
    if (dirs.length) { const [a, b] = dirs[dirs.length - 1].split(/\s+[-–—]\s+/); g.album = b || a; g.artist = b ? a : dirs[dirs.length - 2] || ''; g.title = s; }
    else if (p.length > 1) { g.artist = p[0]; g.album = p[1]; g.title = p.slice(2).join(' - '); } else g.album = s;
  } else if (p.length >= 3) { g.artist = p[0]; g.album = p[1]; g.title = p.slice(2).join(' - '); if (/^\d{1,3}$/.test(g.album)) { g.trackNumber = String(+g.album); g.album = ''; } }
  else if (p.length === 2) { g.artist = p[0]; g.title = p[1]; } else g.title = s;
  return g;
}

/* ---------- labels ---------- */
function openLabels(items) {
  const ch = {}; const lab0 = l => { const n = items.filter(i => i.tags.labels.includes(l)).length; return n === 0 ? 'false' : n === items.length ? 'true' : 'mixed'; };
  const d = sheet({ title: `Label ${one(items.length, 'file')}`, body: '<div class="wrap" id="lb"></div><form class="add"><input id="nl" aria-label="New label" placeholder="New label" maxlength="40" autocomplete="off" enterkeyhint="done"><button class="btn two">Add</button></form>', foot: '<button class="btn" id="ok" disabled>Save labels</button>' });
  const draw = () => { $('#lb', d).innerHTML = allLabels().map(([l]) => `<button class="chip" data-l="${e(l)}" aria-pressed="${ch[l] ?? lab0(l)}"><i class="dot" style="--c:${colorOf(l)}"></i>${e(l)}</button>`).join('') || '<p class="note">Labels are your own tags, such as Road trip or To finish.</p>'; $('#ok', d).disabled = !Object.keys(ch).length; };
  $('#lb', d).onclick = ev => { const l = ev.target.closest('[data-l]')?.dataset.l; if (!l) return; const nx = (ch[l] ?? lab0(l)) === 'true' ? 'false' : 'true'; if (nx === lab0(l)) delete ch[l]; else ch[l] = nx; draw(); };
  $('form', d).onsubmit = ev => { ev.preventDefault(); const v = $('#nl', d).value.trim().replace(/;/g, ','); if (!v) return; const ex = allLabels().find(([l]) => l.toLowerCase() === v.toLowerCase())?.[0] || v; colorOf(ex); if (lab0(ex) !== 'true') ch[ex] = 'true'; $('#nl', d).value = ''; draw(); };
  $('#ok', d).onclick = async () => { d.close(); await relabel(items, ls => { for (const l in ch) ch[l] === 'true' ? ls.add(l) : ls.delete(l); }); if (S.sel) unselect(); };
  draw();
}
function relabel(items, fn, word) { return save(items.map(i => { const ls = new Set(i.tags.labels); fn(ls); const n = [...ls]; return { item: i, set: n.join('\n') === i.tags.labels.join('\n') ? {} : { labels: n } }; }), word); }
function openManage() {
  const d = sheet({ title: 'Your labels', body: '<div id="ml"></div>' });
  const draw = () => $('#ml', d).innerHTML = allLabels().map(([l, n]) => `<button class="item" data-l="${e(l)}"><i class="dot" style="--c:${colorOf(l)}"></i><span>${e(l)}</span><em>${n}</em>${ic('next')}</button>`).join('') || '<p class="note">No labels yet. Open a file and add one under Labels.</p>';
  draw();
  $('#ml', d).onclick = ev => {
    const l = ev.target.closest('[data-l]')?.dataset.l; if (!l) return; let col = colorOf(l);
    const s = sheet({ title: 'Edit label', body: `<label class="f"><span>Name</span><input id="ln" maxlength="40" value="${e(l)}" autocomplete="off"></label><div class="f"><span>Colour</span><div class="swatches">${COLORS.map((c, n) => `<button data-c="${c}" style="--c:${c}" aria-label="Colour ${n + 1}" aria-pressed="${c === col}"></button>`).join('')}</div></div><button class="text" id="rm" style="color:var(--warn)">Delete label</button>`, foot: '<button class="btn" id="ok">Save label</button>' });
    $('.swatches', s).onclick = x => { const c = x.target.dataset.c; if (c) { col = c; $$('[data-c]', s).forEach(b => b.setAttribute('aria-pressed', b.dataset.c === c)); } };
    const having = () => [...S.items.values()].filter(i => i.tags.labels.includes(l));
    $('#ok', s).onclick = async () => { const v = $('#ln', s).value.trim().replace(/;/g, ','); if (!v) return; s.close(); labelColors[v] = col; if (v !== l) { if (await relabel(having(), ls => { ls.delete(l); ls.add(v); })) delete labelColors[l]; } pref.set('labels', labelColors); draw(); list(); };
    $('#rm', s).onclick = async () => { const h = having(); if (h.length && !await ask(`Delete “${l}”?`, `It will be removed from ${one(h.length, 'file')}. The files stay.`, 'Delete label', true)) return; s.close(); if (await relabel(h, ls => ls.delete(l), 'Removed from')) delete labelColors[l]; pref.set('labels', labelColors); draw(); list(); };
  };
}

/* ---------- find details ---------- */
const offline = x => embedded ? 'Online search is switched off in this preview. It works in the installed app.' : !navigator.onLine || x.name === 'TypeError' ? 'No connection to the online database. Check your internet and search again.' : x.message;
function openFind(q, use) {
  const a = q.book ? (q.album || q.guess.album || q.title) : (q.title || q.guess.title), b = q.artist || q.guess.artist || '';
  const d = sheet({ title: q.book ? 'Find this book' : 'Find this song', full: true, body: `<form><label class="f"><span>${q.book ? 'Book title' : 'Title'}</span><input id="fa" value="${e(a)}" autocomplete="off"></label><label class="f"><span>${q.book ? 'Author' : 'Artist'}</span><input id="fb" value="${e(b)}" autocomplete="off" enterkeyhint="search"></label><button class="btn">Search</button></form><div id="rs" style="margin-top:14px" aria-live="polite"></div><p class="note" style="margin-top:16px">Results come from ${q.book ? 'Apple Books and Open Library' : 'MusicBrainz, or Apple Music when that is busy'}.${q.book ? ' They do not list narrators, so add those yourself.' : ''}</p>` });
  let rs = [], turn = 0;
  const go = async () => {
    const t = $('#fa', d).value.trim(), w = $('#fb', d).value.trim(), box = $('#rs', d); if (!t) return $('#fa', d).focus();
    document.activeElement.blur(); const mine = ++turn; box.innerHTML = '<p class="note">Searching…</p>';
    try {
      const got = q.book ? await lookup.books({ album: t, artist: w }) : await lookup.songs({ title: t, artist: w, album: q.album, dur: q.dur });
      if (mine !== turn) return; rs = got; // a newer search has started
      box.innerHTML = (rs.loose ? `<p class="note">Nothing matches that ${q.book ? 'author' : 'artist'}, so these match the title only.</p>` : '') + rs.map((r, n) => `<button class="res" data-n="${n}">${result(r, q.book)}</button>`).join('') || '<p class="note">Nothing found. Try a shorter title, or leave one box empty.</p>'; covers(box);
    } catch (x) { if (mine === turn) box.innerHTML = `<p class="note err">${e(offline(x))}</p>`; }
  };
  $('form', d).onsubmit = ev => { ev.preventDefault(); go(); };
  $('#rs', d).onclick = ev => { const n = ev.target.closest('[data-n]')?.dataset.n; if (n) { d.close(); use(rs[n]); } };
  if (a) go();
}
const result = (r, book) => `<div class="art" data-cv="${e(JSON.stringify(r.covers))}">${sleeve(r.album, book)}</div><div class="t"><strong>${e(book ? r.album : r.title)}</strong><span>${e(r.artist)}</span><span>${e(book ? r.date : [r.album, r.date].filter(Boolean).join(', '))}</span></div>`;
function covers(root) { $$('[data-cv]', root).forEach(a => { const us = JSON.parse(a.dataset.cv); const im = new Image(); im.alt = ''; im.onload = () => { if (im.naturalWidth > 2) a.replaceChildren(im); }; im.onerror = () => { us.shift(); if (us[0]) im.src = us[0]; }; if (us[0]) im.src = us[0]; }); }
async function openBatchFind(us) {
  const book = S.mode === 'book', word = book ? 'book' : 'song'; let stop = false, over = false; const got = [];
  const d = sheet({ title: `Finding ${us.length} ${word}s`, full: true, canClose: () => { stop = true; return true; }, body: `<p class="note" id="st"></p><div class="meter"><i></i></div><button class="item" id="ov" role="switch" aria-checked="false"><span>Replace details I already have</span><i class="box">${ic('check')}</i></button><div id="rs"></div>`, foot: '<button class="btn" id="ok" disabled>Fill in</button>' });
  const btn = () => { const n = got.filter(g => g.on).length; $('#ok', d).disabled = !n || !got.done; $('#ok', d).textContent = got.done ? (n ? `Fill in ${one(n, word)}` : 'Nothing ticked') : 'Searching…'; };
  $('#ov', d).onclick = () => { over = !over; $('#ov', d).setAttribute('aria-checked', over); };
  $('#rs', d).onclick = ev => { const b = ev.target.closest('[data-n]'); if (!b) return; const g = got[b.dataset.n]; if (!g?.r) return; g.on = !g.on; b.setAttribute('aria-checked', g.on); btn(); };
  btn();
  for (let n = 0; n < us.length && !stop; n++) {
    const u = us[n], i = u.items[0], gs = fromName(i, book); $('#st', d).textContent = `Checking ${n + 1} of ${us.length}`; let r, miss = 'No match found';
    const t = book ? first(i, 'album') || gs.album : first(i, 'title') || gs.title, a = joined(i, 'artist') || gs.artist || '';
    try { r = (book ? await lookup.books({ album: t, artist: a }) : await lookup.songs({ title: t, artist: a, album: first(i, 'album'), dur: i.dur }))[0]; if (r && r.fit < .4) r = null; }
    catch (x) { if (embedded || x.name === 'TypeError') { if (!stop) { $('#st', d).textContent = offline(x); $('#st', d).classList.add('err'); } break; } miss = x.message; }
    if (stop) return;
    got[n] = { u, r, on: !!r && r.fit >= .8 }; $('.meter i', d).style.width = (n + 1) / us.length * 100 + '%';
    $('#rs', d).insertAdjacentHTML('beforeend', `<button class="res" role="checkbox" data-n="${n}" aria-checked="${got[n].on}">${r ? result(r, book) : `${art(null, t, book)}<div class="t"><strong>${e(t)}</strong><span>${e(miss)}</span></div>`}${r ? `<i class="box">${ic('check')}</i>` : ''}</button>`); covers($('#rs', d).lastElementChild);
    if (r) $('.t', $('#rs', d).lastElementChild).insertAdjacentHTML('beforeend', `<span>for ${e(book && u.items.length > 1 ? one(u.items.length, 'file') + ' in ' + i.dir : i.name)}</span>`);
    if (n === us.length - 1) $('#st', d).textContent = 'Done. Close matches are ticked. Check the rest before ticking them.';
  }
  got.done = true; btn();
  $('#ok', d).onclick = async () => {
    const pick = got.filter(g => g?.on); $('#ok', d).disabled = true; const jobs = []; let n = 0;
    for (const g of pick) {
      $('#ok', d).textContent = `Getting covers, ${++n} of ${pick.length}`;
      let cover; const need = g.u.items.some(i => !i.hasCover); if ((over || need) && g.r.covers.length) { const b = await lookup.image(g.r.covers); if (b) try { const j = await shrink(b, 1000); cover = { data: new Uint8Array(await j.arrayBuffer()), mime: 'image/jpeg' }; } catch {} }
      if (stop) return;
      for (const i of g.u.items) { const s = {}; for (const k of ['title', 'artist', 'album', 'albumArtist', 'trackNumber', 'totalTracks', 'discNumber', 'date', 'genre']) if (g.r[k] && (over || !first(i, k))) s[k] = toList(k, g.r[k]); jobs.push({ item: i, set: spread(s, book), cover: over || !i.hasCover ? cover : undefined }); }
    }
    d.close(); await save(jobs, 'Filled in'); if (S.sel) unselect();
  };
}

/* ---------- rename ---------- */
const PRE = { music: ['{artist} - {title}', '{track} {title}', '{track} - {artist} - {title}', '{title}'], book: ['{author} - {book}', '{book} - {part}', '{part} - {chapter}', '{series} {number} - {book}'] };
const TOK = { music: ['title', 'artist', 'album', 'track', 'year'], book: ['book', 'author', 'series', 'number', 'part', 'chapter', 'year'] };
function openRename(items) {
  if (!items.length) return; const book = isBook(items[0]), kind = book ? 'book' : 'music', pad = book ? String(items.length).length : 2;
  const val = (i, t) => ({ title: first(i, 'title'), chapter: first(i, 'title'), artist: joined(i, 'artist').replace(/; /g, ', '), author: joined(i, 'artist').replace(/; /g, ', '), album: first(i, 'album'), book: first(i, 'album'), series: first(i, 'series'), number: first(i, 'seriesPart'), year: first(i, 'date').slice(0, 4), track: first(i, 'trackNumber') && first(i, 'trackNumber').padStart(2, '0'), part: first(i, 'trackNumber') && first(i, 'trackNumber').padStart(Math.max(2, pad), '0') })[t];
  const make = (i, pat) => { let miss; const s = pat.replace(/\{(\w+)\}/g, (_, t) => { const v = val(i, t); if (!v) miss ??= t; return v || ''; }).replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|[. ]+$/g, ''); return miss ? { why: `Has no ${miss === 'number' ? 'book number' : miss}, so it keeps its name` } : s ? { name: s.slice(0, 180) + i.name.match(/\.[^.]+$/)[0] } : { why: 'Type a name first' }; };
  let pat = pref.get('pat-' + kind, items.length > 1 && book ? PRE.book[1] : PRE[kind][0]);
  const d = sheet({ title: `Rename ${one(items.length, 'file')}`, full: true, body: `<div id="ps">${PRE[kind].map(p => `<button class="item" role="radio" data-p="${p}"><span>${e(p.replace(/\{(\w)(\w*)\}/g, (_, a, b) => a.toUpperCase() + b))}</span><i class="box" style="border-radius:50%">${ic('check')}</i></button>`).join('')}</div><label class="f" style="margin-top:16px"><span>Or make your own</span><input id="pt" autocomplete="off" autocapitalize="off" spellcheck="false"></label><div class="wrap">${TOK[kind].map(t => `<button class="chip" data-t="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div><h3 class="sec">New names</h3><div id="pv"></div>`, foot: '<button class="btn" id="ok"></button>' });
  let plan = [];
  const draw = keep => {
    if (!keep) $('#pt', d).value = pat; $$('[data-p]', d).forEach(b => b.setAttribute('aria-checked', b.dataset.p === pat));
    const taken = new Set([...S.items.values()].filter(i => !items.includes(i)).map(i => store.pathOf(i).toLowerCase()));
    plan = items.map(i => { const m = make(i, pat); if (m.name) { let n = m.name, k = 2; const at = x => ((i.dir ? i.dir + '/' : '') + x).toLowerCase(); while (taken.has(at(n))) n = m.name.replace(/(\.[^.]+)$/, ` (${k++})$1`); m.name = n; taken.add(at(n)); } else taken.add(store.pathOf(i).toLowerCase()); return { i, ...m }; });
    $('#pv', d).innerHTML = plan.slice(0, 60).map(p => `<div class="rn"><s>${e(p.i.name)}</s>${p.name ? p.name === p.i.name ? '<span class="note">Already named this way</span>' : `<b>${e(p.name)}</b>` : `<span class="note err">${e(p.why)}</span>`}</div>`).join('') + (plan.length > 60 ? `<p class="note" style="padding-top:10px">And ${plan.length - 60} more.</p>` : '');
    const n = plan.filter(p => p.name && p.name !== p.i.name).length; $('#ok', d).disabled = !n; $('#ok', d).textContent = n ? `Rename ${one(n, 'file')}` : 'Nothing to rename';
  };
  $('#ps', d).onclick = ev => { const p = ev.target.closest('[data-p]')?.dataset.p; if (p) { pat = p; draw(); } };
  $('#pt', d).oninput = ev => { pat = ev.target.value; draw(true); };
  $$('[data-t]', d).forEach(b => b.onclick = () => { const n = $('#pt', d), at = n.selectionStart ?? n.value.length; n.setRangeText(`{${b.dataset.t}}`, at, n.selectionEnd ?? at, 'end'); pat = n.value; draw(true); });
  $('#ok', d).onclick = async () => { pref.set('pat-' + kind, pat); d.close(); await renameAll(plan.filter(p => p.name && p.name !== p.i.name), 'Renamed'); if (S.sel) unselect(); };
  draw();
}
async function renameAll(plan, word) {
  const p = progress('Renaming', plan.length), undo = [], fails = []; let n = 0, todo = plan.slice(), swaps = 0;
  while (todo.length && !p.stop) {
    const { i, name } = todo.shift(), old = i.name, path = store.pathOf(i);
    // Another file in this batch may still hold the name. Do that one first.
    if (todo.some(t => t.i.dir === i.dir && t.i.name.toLowerCase() === name.toLowerCase()) && swaps++ < todo.length + 1) { todo.push({ i, name }); continue; }
    swaps = 0; p.step(++n, old);
    try { await store.rename(i, name); undo.unshift({ i, name: old }); if (kinds[path]) { kinds[store.pathOf(i)] = kinds[path]; delete kinds[path]; } if (!i.mem) { store.del('songs', path); await load(i, true); } } catch (x) { fails.push({ i, why: x.message }); }
  }
  pref.set('kinds', kinds); p.end(); list();
  if (fails.length) failed('renamed', fails.map(f => [f.i.name, f.why]), undo.length, () => renameAll(undo, 'Restored'));
  else if (undo.length) toast(`${word} ${one(undo.length, 'file')}.`, 'Undo', () => renameAll(undo, 'Restored'));
}

/* ---------- menu ---------- */
function openMenu() {
  const mem = !S.root, edited = [...S.items.values()].filter(i => i.edited).length;
  const it = (id, icon, t, x = '') => `<button class="item" id="${id}">${ic(icon)}<span>${t}</span><em>${e(x)}</em></button>`;
  const d = sheet({ title: 'Menu', body: it('ms', 'sort', 'Sort by', SORTS[S.sort]) + it('ml', 'label', 'Your labels', allLabels().length || '') + (canFolder ? it('mf', 'folder', mem ? 'Choose folder' : 'Change folder', S.root?.name || '') : '') + (mem ? it('mo', 'folder', 'Open other files') : it('mr', 'refresh', 'Check for new files')) + (mem && edited && !embedded ? it('md', 'save', 'Download edited copies', edited) : '') });
  const on = (id, fn) => { const b = $('#' + id, d); if (b) b.onclick = () => { d.close(); fn(); }; };
  on('ms', () => { const s = sheet({ title: 'Sort by', body: Object.entries(SORTS).map(([k, t]) => `<button class="item" role="radio" aria-checked="${k === S.sort}" data-s="${k}"><span>${t}</span><i class="box" style="border-radius:50%">${ic('check')}</i></button>`).join('') }); $('.db', s).onclick = ev => { const k = ev.target.closest('[data-s]')?.dataset.s; if (k) { S.sort = k; pref.set('sort', k); s.close(); scrollTo(0, 0); list(); } }; });
  on('ml', openManage); on('mf', chooseFolder); on('mr', openFolder); on('mo', () => $('#pickFiles').click());
  on('md', async () => { for (const i of S.items.values()) if (i.edited) { const a = document.createElement('a'); a.href = URL.createObjectURL(i.mem); a.download = i.name; a.click(); i.edited = false; await new Promise(r => setTimeout(r, 400)); } });
}

/* ---------- begin ---------- */
if ('serviceWorker' in navigator && !embedded && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
(async () => {
  if (embedded) { renderStart(); return loadSamples(); }
  if (canFolder) S.root = await store.get('kv', 'root') || null;
  if (S.root) try { if (await S.root.queryPermission({ mode: 'readwrite' }) === 'granted') return openFolder(); } catch { S.root = null; }
  renderStart();
})();
