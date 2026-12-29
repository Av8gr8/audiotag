// Opening animation, from Loose Change: records drop onto digital camo and pile up, then the camo breaks up. A tap skips it.
// Kept apart from the app's own script so it can never stop the app from opening.
(() => {
  const sp = document.getElementById('splash'), cv = sp.querySelector('canvas'), g = cv.getContext('2d');
  let over = false, painted = false, tries = 0;
  const end = () => { if (over) return; over = true; if (!painted) return sp.remove(); sp.classList.add('out'); setTimeout(() => sp.remove(), 500); };
  setTimeout(() => sp.remove(), 3000);
  if (!g || matchMedia('(prefers-reduced-motion:reduce)').matches) return sp.remove();
  sp.addEventListener('pointerdown', end); setTimeout(end, 2400);
  const begin = () => { if (over) return; if (innerWidth < 50 || innerHeight < 50) return void (tries++ < 20 ? setTimeout(begin, 25) : end()); try { run(); } catch { sp.remove(); } };
  function run() {
    const W = innerWidth, H = innerHeight, q = Math.min(devicePixelRatio || 1, 2.5); cv.width = W * q; cv.height = H * q; g.scale(q, q);
    const B = W < 700 ? 8 : 11, cw = Math.ceil(W / B), ch = Math.ceil(H / B), cn = cw * ch, cam = document.createElement('canvas'), k = cam.getContext('2d'); cam.width = cw; cam.height = ch;
    const field = () => {
      const lw = Math.ceil(cw / 6) + 2, lh = Math.ceil(ch / 3.5) + 2, rnd = n => Array.from({ length: n }, Math.random), L = rnd(lw * lh), Q = rnd((cw / 2 + 1 | 0) * (ch / 2 + 1 | 0) + cw), s = t => t * t * (3 - 2 * t), o = new Float32Array(cn);
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const u = x / 6, v = y / 3.5, i = u | 0, j = v | 0, a = s(u - i), b = s(v - j), l = (m, n) => L[n * lw + m]; o[y * cw + x] = (l(i, j) * (1 - a) + l(i + 1, j) * a) * (1 - b) + (l(i, j + 1) * (1 - a) + l(i + 1, j + 1) * a) * b + .24 * Q[(y >> 1) * (cw / 2 + 1 | 0) + (x >> 1)] + .1 * Math.random(); }
      return o;
    };
    const img = k.createImageData(cw, ch), put = (i, c) => img.data.set(c, i * 4);
    for (let i = 0; i < cn; i++) put(i, [70, 81, 47, 255]);
    for (const [c, share] of [[[38, 45, 27, 255], .34], [[90, 101, 60, 255], .24], [[124, 116, 72, 255], .11]]) { const f = field(), cut = f.slice().sort()[Math.floor(cn * (1 - share))]; for (let i = 0; i < cn; i++) if (f[i] > cut) put(i, c); }
    k.putImageData(img, 0, 0);
    const order = Array.from({ length: cn }, (_, i) => i); for (let i = cn - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [order[i], order[j]] = [order[j], order[i]]; }
    let gone = 0, outT = 0;
    const mid = ['#dfb24e', '#f6efdc', '#2f9e63', '#c8452f', '#3b7fb8'];
    const D = Array.from({ length: Math.round(Math.min(18, Math.max(11, W / 32))) }, (_, i) => ({ gold: i % 6 === 2, m: mid[i % 5], r: 34 + Math.random() * 18, x: 50 + Math.random() * (W - 100), y: -40 - i * 24 - Math.random() * 50, vx: (Math.random() - .5) * 260, vy: 900, a: Math.random() * 6, va: (Math.random() - .5) * 9 }));
    const step = h => {
      for (const c of D) { c.vy += (over ? 6000 : 4200) * h; c.x += c.vx * h; c.y += c.vy * h; c.a += c.va * h; if (c.x < c.r) { c.x = c.r; c.vx = Math.abs(c.vx) * .6; } if (c.x > W - c.r) { c.x = W - c.r; c.vx = -Math.abs(c.vx) * .6; } if (!over && c.y > H - c.r) { c.y = H - c.r; c.vy *= -.42; c.vx *= .9; c.va = c.vx / c.r; } }
      if (!over) for (let i = 0; i < D.length; i++) for (let j = i + 1; j < D.length; j++) { const a = D[i], b = D[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, o = a.r + b.r - d; if (o > 0 && a.y > 0 && b.y > 0) { const nx = dx / d, ny = dy / d, v = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny; a.x -= nx * o / 2; a.y -= ny * o / 2; b.x += nx * o / 2; b.y += ny * o / 2; if (v < 0) { const f = -v * .68; a.vx -= f * nx; a.vy -= f * ny; b.vx += f * nx; b.vy += f * ny; } a.va *= .9; b.va *= .9; } }
    };
    const disc = (r, c) => { g.fillStyle = c; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); };
    const paint = () => {
      g.clearRect(0, 0, W, H);
      if (over) { const to = Math.min(cn, Math.ceil(cn * (outT / .32) ** 1.4)); for (; gone < to; gone++) img.data[order[gone] * 4 + 3] = 0; k.putImageData(img, 0, 0); }
      g.imageSmoothingEnabled = false; g.drawImage(cam, 0, 0, cw * B, ch * B); sp.style.background = 'none';
      for (const c of D) {
        if (c.y < -c.r) continue;
        g.save(); g.translate(c.x, c.y + 4); disc(c.r + 4, 'rgba(10,13,6,.3)'); g.translate(0, -4); g.rotate(c.a);
        disc(c.r, c.gold ? '#d2a649' : '#1c1d17'); g.lineWidth = 1; g.strokeStyle = c.gold ? '#5d431880' : '#ffffff2b';
        for (const f of [.9, .76, .62]) { g.beginPath(); g.arc(0, 0, c.r * f, 0, 7); g.stroke(); }
        g.fillStyle = '#ffffff24'; for (const s of [0, Math.PI]) { g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, c.r * .95, s, s + .5); g.fill(); }
        disc(c.r * .42, c.gold ? '#0b2149' : c.m); g.fillStyle = '#1c1d1766'; g.fillRect(-c.r * .22, -c.r * .24, c.r * .44, c.r * .07); disc(c.r * .06, '#1c1d17'); g.restore();
      }
    };
    let last = 0, t = 0;
    const tick = n => { if (!sp.isConnected) return; try { const d = Math.min(.034, last ? (n - last) / 1000 : .016); last = n; t += d; if (t > 1.05) end(); if (over) outT += d; for (let i = 0; i < 4; i++) step(d / 4); paint(); painted = true; requestAnimationFrame(tick); } catch { sp.remove(); } };
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(() => requestAnimationFrame(begin));
})();
