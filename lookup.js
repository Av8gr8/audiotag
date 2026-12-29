// Online details. Songs: MusicBrainz and the Cover Art Archive, with Apple's catalogue as backup. Audiobooks: Apple's audiobook catalogue and Open Library.
let last = 0, chain = Promise.resolve();
// MusicBrainz allows one request a second.
function polite(url) {
  const run = chain.then(async () => {
    for (let i = 0; ; i++) {
      await new Promise(r => setTimeout(r, Math.max(0, last + 1100 - Date.now()))); last = Date.now();
      const r = await fetch(url, { headers: { Accept: 'application/json' } });
      if (r.status === 503 && i < 1) { last = Date.now() + 1000; continue; }
      if (!r.ok) throw new Error('The music database is busy. Try again in a minute.');
      return r.json();
    }
  });
  chain = run.catch(() => {}); return run;
}
const q = s => '"' + s.replace(/[\\"]/g, '\\$&') + '"';
export const norm = s => (s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export function alike(a, b) {
  a = norm(a); b = norm(b); if (!a || !b) return 0; if (a === b) return 1;
  const A = new Set(a.split(' ')), B = new Set(b.split(' ')); let n = 0; for (const w of A) if (B.has(w)) n++;
  return 2 * n / (A.size + B.size);
}
const names = c => (c || []).map(x => x.name + (x.joinphrase || '')).join('');
const cap = s => s.replace(/(^|[\s-])\p{L}/gu, m => m.toUpperCase());

// Asks MusicBrainz first. If it is busy or has nothing, asks Apple, and leaves MusicBrainz alone for a minute.
let restUntil = 0;
export async function songs(q) {
  let err;
  if (Date.now() > restUntil) {
    try { const r = await fromMusicBrainz(q); if (r.length && r[0].fit >= .4) return r; } catch (x) { err = x; restUntil = Date.now() + 60000; }
  }
  try {
    const r = await fromApple(q); if (r.length || !q.artist) return r;
    const t = await fromApple({ ...q, artist: '' }); for (const c of t) c.fit -= .25; t.loose = t.length > 0; return t; // the artist in the file may be wrong
  } catch (x) { throw err || x; }
}
let appleNext = 0;
async function fromApple({ title, artist, album, dur }) {
  // Apple allows about 20 searches a minute: the first few go straight through, long runs slow down.
  const now = Date.now(); appleNext = Math.max(appleNext, now - 24000) + 3000;
  if (appleNext > now) await new Promise(r => setTimeout(r, appleNext - now));
  const r = await fetch('https://itunes.apple.com/search?' + new URLSearchParams({ media: 'music', entity: 'song', limit: 25, term: [title, artist].filter(Boolean).join(' ') }));
  if (!r.ok) throw new Error('The music databases are busy. Try again in a minute.');
  const seen = new Set();
  return ((await r.json()).results || []).filter(x => x.trackName).map(x => {
    const c = {
      title: x.trackName, artist: x.artistName, album: (x.collectionName || '').replace(/ - (Single|EP)$/, ''), albumArtist: x.collectionArtistName || x.artistName, date: (x.releaseDate || '').slice(0, 4),
      trackNumber: x.trackNumber ? String(x.trackNumber) : '', totalTracks: x.trackCount ? String(x.trackCount) : '', discNumber: x.discCount > 1 ? String(x.discNumber) : '', genre: x.primaryGenreName || '', dur: (x.trackTimeMillis || 0) / 1000,
      covers: x.artworkUrl100 ? [x.artworkUrl100.replace('100x100bb', '600x600bb'), x.artworkUrl100] : [],
    };
    c.fit = (alike(c.title, title) + (artist ? alike(c.artist, artist) : .5)) / 2 - (dur && c.dur && Math.abs(dur - c.dur) > 8 ? .3 : 0) + (album ? alike(c.album, album) * .1 : 0) - (/[([]/.test(c.title) && !/[([]/.test(title) ? .05 : 0);
    return c;
  }).filter(c => { const k = [norm(c.title), norm(c.artist), norm(c.album)].join('|'); return !seen.has(k) && seen.add(k); }).sort((a, b) => b.fit - a.fit).slice(0, 10);
}
async function fromMusicBrainz({ title, artist, album, dur }) {
  const parts = [`recording:${q(title)}`]; if (artist) parts.push(`artist:${q(artist)}`);
  const get = p => polite('https://musicbrainz.org/ws/2/recording?fmt=json&limit=25&query=' + encodeURIComponent(p));
  let d = await get(parts.join(' AND '));
  if (!d.recordings?.length) d = await get([title, artist].filter(Boolean).join(' ').replace(/[+\-!(){}\[\]^"~*?:\\\/&|]/g, ' '));
  const out = [], seen = new Set();
  for (const r of d.recordings || []) {
    const rel = (r.releases || []).map(x => {
      const g = x['release-group'] || {}, sec = g['secondary-types'] || [];
      return { x, g, s: (x.status === 'Official' ? 4 : 0) + (g['primary-type'] === 'Album' ? 3 : g['primary-type'] ? 1 : 0) - sec.length * 3 + alike(x.title, album) * 8, d: x.date || '9999' };
    }).sort((a, b) => b.s - a.s || a.d.localeCompare(b.d))[0];
    const c = { title: r.title, artist: names(r['artist-credit']), dur: (r.length || 0) / 1000, covers: [] };
    if (rel) {
      const m = rel.x.media?.[0], tr = m?.track?.[0];
      Object.assign(c, {
        album: rel.x.title, albumArtist: names(rel.x['artist-credit']) || c.artist, date: (rel.x.date || r['first-release-date'] || '').slice(0, 4),
        trackNumber: /^\d+$/.test(tr?.number) ? tr.number : '', totalTracks: m?.['track-count'] ? String(m['track-count']) : '', discNumber: rel.x.media?.[0]?.position > 1 ? String(m.position) : '',
        covers: [`https://coverartarchive.org/release/${rel.x.id}/front-500`, rel.g.id && `https://coverartarchive.org/release-group/${rel.g.id}/front-500`].filter(Boolean),
      });
    }
    const g = (r.tags || []).slice().sort((a, b) => b.count - a.count)[0]; c.genre = g ? cap(g.name) : '';
    c.fit = (alike(c.title, title) + (artist ? alike(c.artist, artist) : .5)) / 2 - (dur && c.dur && Math.abs(dur - c.dur) > 8 ? .3 : 0) + (album ? alike(c.album, album) * .1 : 0) + (rel ? Math.max(0, rel.s) * .01 : 0);
    const key = [norm(c.title), norm(c.artist), norm(c.album)].join('|'); if (seen.has(key)) continue; seen.add(key); out.push(c);
  }
  return out.sort((a, b) => b.fit - a.fit).slice(0, 10);
}
const cleanTitle = t => t.replace(/\s*[([][^)\]]*(unabridged|abridged|audiobook|edition)[^)\]]*[)\]]/gi, '').replace(/\s*[-,:]?\s*\b(unabridged|abridged)\b\.?/gi, '').trim() || t;
const short = t => t.split(/\s*[:;]\s/)[0];
async function openLibrary(title, author) {
  const r = await fetch('https://openlibrary.org/search.json?limit=12&fields=title,author_name,first_publish_year,cover_i&' + new URLSearchParams({ title, ...(author ? { author } : {}) }));
  if (!r.ok) throw new Error('The book databases are busy. Try again in a minute.');
  return ((await r.json()).docs || []).map(b => ({ album: b.title, artist: (b.author_name || []).slice(0, 2).join('; '), date: b.first_publish_year ? String(b.first_publish_year) : '', covers: b.cover_i ? [`https://covers.openlibrary.org/b/id/${b.cover_i}-L.jpg`] : [] }));
}
async function appleBooks(title, author) {
  const r = await fetch('https://itunes.apple.com/search?' + new URLSearchParams({ media: 'audiobook', entity: 'audiobook', limit: 12, term: [title, author].filter(Boolean).join(' ') }));
  if (!r.ok) throw new Error('The book databases are busy. Try again in a minute.');
  return ((await r.json()).results || []).filter(b => b.collectionName).map(b => ({ album: cleanTitle(b.collectionName), artist: b.artistName || '', date: (b.releaseDate || '').slice(0, 4), covers: b.artworkUrl100 ? [b.artworkUrl100.replace('100x100bb', '600x600bb'), b.artworkUrl100] : [] }));
}
// Returns the matches, best first. loose is true when nothing fits the author and only the title was used.
export async function books({ album, artist }) {
  const title = cleanTitle(album);
  const ask = async author => {
    const got = await Promise.allSettled([appleBooks(title, author), openLibrary(title, author)]);
    if (got.every(g => g.status === 'rejected')) throw got[0].reason;
    return got.flatMap(g => g.value || []);
  };
  const score = b => ({ ...b, genre: 'Audiobook', by: artist ? alike(b.artist, artist) : .5, fit: (Math.max(alike(b.album, title), alike(short(b.album), short(title))) + (artist ? alike(b.artist, artist) : .5)) / 2 + (b.covers.length ? .02 : 0) - (/^(summary|workbook|study guide|analysis|conversation|sidekick)\b/i.test(b.album) && !/^(summary|workbook|study)/i.test(title) ? .3 : 0) });
  let all = (await ask(artist)).map(score), loose = false;
  if (artist && !all.some(b => b.by >= .5 && b.fit >= .5)) { all = all.concat((await ask('')).map(score)); loose = !all.some(b => b.by >= .5 && b.fit >= .5); }
  const seen = new Set(), out = all.sort((a, b) => b.fit - a.fit).filter(b => { const k = [norm(b.album), norm(b.artist), b.covers[0]].join('|'); return !seen.has(k) && seen.add(k); }).slice(0, 12);
  out.loose = loose && out.length > 0; return out;
}
export async function image(urls) {
  for (const u of urls) { try { const r = await fetch(u); if (r.ok) return await r.blob(); } catch {} }
  return null;
}
