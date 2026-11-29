// Sezione video di Mosaico: caricata solo quando si apre un video, così la parte foto resta leggera.
// Tappa 1: forme disegnate a mano (ovale, rettangolo, poligono) che l'app fa seguire lungo il video,
// correzioni a punti chiave, effetti mosaico/sfocatura/nero, esportazione MP4 con l'audio originale.
// Riusa dallo script principale: pathOf, rotP, toLocal, segDist, midpoints, translated, boxBlur, def, deliver.
const MB_URL = 'https://cdn.jsdelivr.net/npm/mediabunny@1.66.5/dist/bundles/mediabunny.min.mjs';
const $ = id => document.getElementById(id);
const SQ = Math.SQRT1_2;
let mb = null, V = null;

// --- interfaccia ------------------------------------------------------------------
function buildUI() {
  document.querySelector('header').hidden = $('stage').hidden = document.querySelector('footer').hidden = true;
  $('vroot')?.remove();
  const root = document.createElement('div');
  root.id = 'vroot';
  root.style.cssText = 'flex:1;display:flex;flex-direction:column;min-height:0';
  root.innerHTML = `
  <header>
    <button id="vclose">✕ Foto</button>
    <div class="row"><button id="vundo" disabled>Annulla</button><button id="vdel" disabled>Elimina</button></div>
    <button id="vsave" class="primary" disabled>Salva video</button>
  </header>
  <div id="vstage" style="flex:1;position:relative;display:flex;align-items:center;justify-content:center;min-height:0;touch-action:none;overflow:hidden">
    <div id="vwrap" style="position:relative"><canvas id="vview" style="display:block"></canvas>
      <canvas id="vui" style="position:absolute;inset:0;width:100%;height:100%"></canvas></div>
  </div>
  <footer>
    <div class="row">
      <button id="vprev" title="Fotogramma precedente">◀︎</button>
      <button id="vplay" style="min-width:3.2em">▶︎</button>
      <button id="vnext" title="Fotogramma successivo">▶︎|</button>
      <span id="vtimeL" style="flex:1;text-align:right;font-variant-numeric:tabular-nums;font-size:14px">0:00.0</span>
    </div>
    <div style="position:relative">
      <input id="vtime" type="range" min="0" max="1" step="0.001" value="0" style="width:100%">
      <canvas id="vmarks" style="display:block;width:100%;height:8px"></canvas>
    </div>
    <div class="tools" style="grid-template-columns:1fr 1fr 1fr">
      <button id="vfollow" disabled>Segui ▸</button>
      <button id="vstart" disabled>Inizia qui</button>
      <button id="vend" disabled>Finisci qui</button>
    </div>
    <div class="tools">
      <button id="vorig">Tieni premuto: originale</button>
      <div class="seg" id="vmodes">
        <button data-m="ellipse" class="on">Ovale</button><button data-m="rect">Rett.</button><button data-m="poly">Poligono</button>
      </div>
    </div>
    <div class="seg" id="veffects">
      <button data-e="mosaic">Mosaico</button><button data-e="blur">Sfocatura</button><button data-e="black">Nero</button>
    </div>
    <div class="row" id="vamountRow">
      <span class="lbl" id="vamountL">Quadretti</span>
      <input id="vamount" type="range" min="10" max="80" step="1" value="34">
      <span id="vamountV" class="val">34</span>
    </div>
    <div class="hint" id="vhint"></div>
  </footer>`;
  document.body.appendChild(root);
  $('vclose').onclick = closeVideo;
}
function setHint(t) { const h = $('vhint'); if (h) h.textContent = t; }
const HINT = 'Fermati dove compare un volto, una targa o un marchio e disegna una forma · «Segui ▸» la fa seguire · se scivola, rimettila a posto in quel punto';
function closeVideo() {
  if (V) { V.stop = true; V.playing = false; }
  $('vroot')?.remove(); V = null;
  document.querySelector('header').hidden = $('stage').hidden = document.querySelector('footer').hidden = false;
}

// --- apertura -----------------------------------------------------------------------
export async function openVideo(file) {
  buildUI();
  setHint('Carico il video…');
  try {
    mb ||= await import(MB_URL);
    const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('nel file non c\'è una traccia video');
    if (!(await track.canDecode())) throw new Error('questo browser non sa leggere il formato del video');
    const W = track.displayWidth, H = track.displayHeight;
    const t0 = await track.getFirstTimestamp();
    const dur = (await track.computeDuration()) - t0;
    const fps = (await track.computePacketStats(120)).averagePacketRate || 30;
    const PW = Math.min(960, W), sc = PW / W, PH = Math.round(H * sc);
    V = { file, input, track, W, H, t0, dur, fps, PW, PH, sc, t: 0, covs: [], sel: -1, hist: [], mode: 'ellipse',
      name: file.name.replace(/\.[^.]+$/, ''), playing: false, stop: false, held: false,
      sink: new mb.CanvasSink(track, { width: PW, height: PH, fit: 'fill', poolSize: 3 }) };
    const view = $('vview'), ui = $('vui');
    view.width = ui.width = PW; view.height = ui.height = PH;
    V.frame = document.createElement('canvas'); V.frame.width = PW; V.frame.height = PH;
    V.fctx = V.frame.getContext('2d', { willReadFrequently: true });
    V.vctx = view.getContext('2d', { willReadFrequently: true }); V.uctx = ui.getContext('2d');
    V.pmask = Object.assign(document.createElement('canvas'), { width: PW, height: PH }).getContext('2d', { willReadFrequently: true });
    $('vtime').max = dur;
    wire(); fit(); syncControls();
    await show(0);
    setHint(HINT);
  } catch (e) {
    console.error(e);
    setHint('Impossibile aprire il video: ' + e.message);
  }
}
function fit() {
  const st = $('vstage').getBoundingClientRect(), s = Math.min(st.width / V.PW, st.height / V.PH);
  for (const c of [$('vview'), $('vui')]) { c.style.width = V.PW * s + 'px'; c.style.height = V.PH * s + 'px'; }
}

// --- tempo: forme con punti chiave -------------------------------------------------
// copertura = { shape: {t, eff, cols, blur}, keys: [{t, g}], a, b }  (g = geometria in pixel del video)
const lerp = (a, b, u) => a + (b - a) * u;
function lerpG(g1, g2, u) {
  if (g1.pts) return g1.pts.length === g2.pts.length ? { pts: g1.pts.map((p, i) => [lerp(p[0], g2.pts[i][0], u), lerp(p[1], g2.pts[i][1], u)]) } : g1;
  let dr = (g2.rot || 0) - (g1.rot || 0); dr = Math.atan2(Math.sin(dr), Math.cos(dr));
  return { cx: lerp(g1.cx, g2.cx, u), cy: lerp(g1.cy, g2.cy, u), rx: lerp(g1.rx, g2.rx, u), ry: lerp(g1.ry, g2.ry, u), rot: (g1.rot || 0) + dr * u };
}
function geomAt(c, t) {
  const e = 0.5 / V.fps;
  if (t < c.a - e || t > c.b + e) return null;
  const k = c.keys;
  if (t <= k[0].t) return k[0].g;
  if (t >= k[k.length - 1].t) return k[k.length - 1].g;
  let i = 1; while (k[i].t < t) i++;
  return lerpG(k[i - 1].g, k[i].g, (t - k[i - 1].t) / (k[i].t - k[i - 1].t));
}
function setKey(c, t, g) {
  const e = 0.5 / V.fps, i = c.keys.findIndex(q => Math.abs(q.t - t) < e);
  if (i >= 0) c.keys[i] = { t: c.keys[i].t, g };
  else { c.keys.push({ t, g }); c.keys.sort((p, q) => p.t - q.t); }
}
const shapeAt = (c, t) => { const g = geomAt(c, t); return g ? { ...c.shape, ...g } : null; };
function bboxFull(s) {
  if (s.pts) { const xs = s.pts.map(p => p[0]), ys = s.pts.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; }
  const co = Math.abs(Math.cos(s.rot || 0)), si = Math.abs(Math.sin(s.rot || 0));
  const hx = s.t === 'ellipse' ? Math.hypot(s.rx * co, s.ry * si) : s.rx * co + s.ry * si;
  const hy = s.t === 'ellipse' ? Math.hypot(s.rx * si, s.ry * co) : s.rx * si + s.ry * co;
  return [s.cx - hx, s.cy - hy, s.cx + hx, s.cy + hy];
}

// --- effetti su un fotogramma (anteprima k<1, esportazione k=1) ----------------------
function blurPatch(srcCanvas, x0, y0, bw, bh, r, w, h) {
  const pad = Math.ceil(r * 2), ex0 = Math.max(0, x0 - pad), ey0 = Math.max(0, y0 - pad);
  const ew = Math.min(w, x0 + bw + pad) - ex0, eh = Math.min(h, y0 + bh + pad) - ey0;
  const q = Math.max(1, r / 4), sw = Math.max(1, Math.round(ew / q)), sh = Math.max(1, Math.round(eh / q));
  const c1 = Object.assign(document.createElement('canvas'), { width: sw, height: sh }), x1 = c1.getContext('2d', { willReadFrequently: true });
  x1.drawImage(srcCanvas, ex0, ey0, ew, eh, 0, 0, sw, sh);
  const id = x1.getImageData(0, 0, sw, sh), rr = Math.max(1, Math.round(r / q / 1.7));
  for (let p = 0; p < 3; p++) boxBlur(id.data, sw, sh, rr);
  x1.putImageData(id, 0, 0);
  const c2 = Object.assign(document.createElement('canvas'), { width: ew, height: eh }), x2 = c2.getContext('2d', { willReadFrequently: true });
  x2.imageSmoothingQuality = 'high'; x2.drawImage(c1, 0, 0, ew, eh);
  return x2.getImageData(x0 - ex0, y0 - ey0, bw, bh).data;
}
function applyEffects(ctx, w, h, k, t, mctx) {
  const act = [];
  for (const c of V.covs) { const s = shapeAt(c, t); if (s) act.push(s); }
  if (!act.length) return;
  const boxes = act.map(s => { const b = bboxFull(s);
    const x0 = Math.max(0, Math.floor(b[0] * k) - 2), y0 = Math.max(0, Math.floor(b[1] * k) - 2);
    const x1 = Math.min(w, Math.ceil(b[2] * k) + 2), y1 = Math.min(h, Math.ceil(b[3] * k) + 2);
    return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null; });
  let u = null, pad = 0;
  act.forEach((s, i) => { const b = boxes[i]; if (!b) return;
    if ((s.eff || 'mosaic') === 'mosaic') pad = Math.max(pad, w / (s.cols || 34));
    u = u ? [Math.min(u[0], b[0]), Math.min(u[1], b[1]), Math.max(u[2], b[2]), Math.max(u[3], b[3])] : b; });
  if (!u) return;
  // zona di lavoro allargata di un quadretto: le medie dei quadretti usano anche i pixel fuori dalla forma
  const ux0 = Math.max(0, Math.floor(u[0] - pad)), uy0 = Math.max(0, Math.floor(u[1] - pad));
  const ux1 = Math.min(w, Math.ceil(u[2] + pad)), uy1 = Math.min(h, Math.ceil(u[3] + pad)), rw = ux1 - ux0;
  const img = ctx.getImageData(ux0, uy0, rw, uy1 - uy0), d = img.data, o = d.slice();
  mctx.fillStyle = '#fff';
  act.forEach((s, n) => {
    const b = boxes[n]; if (!b) return;
    const [x0, y0, x1, y1] = b, bw = x1 - x0, bh = y1 - y0;
    mctx.setTransform(1, 0, 0, 1, 0, 0); mctx.clearRect(x0, y0, bw, bh);
    mctx.setTransform(k, 0, 0, k, 0, 0); mctx.fill(pathOf(s)); mctx.setTransform(1, 0, 0, 1, 0, 0);
    const md = mctx.getImageData(x0, y0, bw, bh).data;
    mctx.clearRect(x0, y0, bw, bh);
    const eff = s.eff || 'mosaic', cols = s.cols || 34, bs = w / cols, cache = new Map();
    const bp = eff === 'blur' ? blurPatch(ctx.canvas, x0, y0, bw, bh, (s.blur || 8) * Math.max(V.W, V.H) / 400 * k, w, h) : null;
    const mean = (bx, by) => {      // stessa griglia delle foto: W/cols, ancorata in basso a sinistra
      const key = bx * 100000 + by; let m = cache.get(key); if (m) return m;
      const xa = Math.max(ux0, Math.ceil(bx * bs)), xb = Math.min(ux1, Math.ceil((bx + 1) * bs));
      const ya = Math.max(uy0, Math.floor(h - 1 - (by + 1) * bs) + 1), yb = Math.min(uy1, Math.floor(h - 1 - by * bs) + 1);
      let r = 0, g = 0, bl = 0, c = 0;
      for (let y = ya; y < yb; y++) { let i = ((y - uy0) * rw + xa - ux0) * 4;
        for (let x = xa; x < xb; x++, i += 4) { r += o[i]; g += o[i + 1]; bl += o[i + 2]; c++; } }
      m = c ? [r / c, g / c, bl / c] : [0, 0, 0]; cache.set(key, m); return m;
    };
    for (let y = y0; y < y1; y++) {
      const by = Math.floor((h - 1 - y) / bs); let j = (y - y0) * bw * 4 + 3, i = ((y - uy0) * rw + x0 - ux0) * 4;
      for (let x = x0; x < x1; x++, j += 4, i += 4) {
        if (md[j] < 128) continue;            // bordo netto
        if (eff === 'mosaic') { const m = mean(Math.floor(x / bs), by); d[i] = m[0]; d[i + 1] = m[1]; d[i + 2] = m[2]; }
        else if (eff === 'blur') { const p = j - 3; d[i] = bp[p]; d[i + 1] = bp[p + 1]; d[i + 2] = bp[p + 2]; }
        else d[i] = d[i + 1] = d[i + 2] = 0;
      }
    }
  });
  ctx.putImageData(img, ux0, uy0);
}

// --- anteprima -------------------------------------------------------------------------
let showTok = 0;
async function show(t) {
  const tok = ++showTok;
  V.t = Math.max(0, Math.min(t, V.dur));
  const wc = await V.sink.getCanvas(V.t0 + Math.min(V.t, V.dur - 1e-4));
  if (!V || tok !== showTok || !wc) return;
  V.fctx.drawImage(wc.canvas, 0, 0);
  compose();
}
function compose() {
  V.vctx.drawImage(V.frame, 0, 0);
  if (!V.held) applyEffects(V.vctx, V.PW, V.PH, V.sc, V.t, V.pmask);
  drawUI(); updateTime();
}
const fmt = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
function updateTime() {
  $('vtimeL').textContent = `${fmt(V.t)} / ${fmt(V.dur)}`;
  if (!V.scrubbing) $('vtime').value = V.t;
  const mc = $('vmarks'), r = mc.getBoundingClientRect(), x = mc.getContext('2d');
  mc.width = Math.max(1, Math.round(r.width)); mc.height = 8;
  x.clearRect(0, 0, mc.width, 8);
  V.covs.forEach((c, i) => {   // strisce: dove c'è una copertura (in blu quella selezionata)
    x.fillStyle = i === V.sel ? '#0a84ff' : 'rgba(255,255,255,.45)';
    x.fillRect(c.a / V.dur * mc.width, i === V.sel ? 0 : 2, Math.max(2, (c.b - c.a) / V.dur * mc.width), i === V.sel ? 8 : 4);
  });
  $('vundo').disabled = !V.hist.length; $('vdel').disabled = V.sel < 0; $('vsave').disabled = false;
  for (const id of ['vfollow', 'vstart', 'vend']) $(id).disabled = V.sel < 0;
}
async function play() {
  if (V.playing) { V.playing = false; return; }
  V.playing = true; $('vplay').textContent = '❚❚'; V.sel = -1;
  if (V.t >= V.dur - 1 / V.fps) V.t = 0;
  const base = V.t, start = performance.now();
  try {
    for await (const wc of V.sink.canvases(V.t0 + base)) {
      if (!V || !V.playing) break;
      const t = wc.timestamp - V.t0, wait = (t - base) * 1000 - (performance.now() - start);
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
      if (!V || !V.playing) break;
      V.t = t; V.fctx.drawImage(wc.canvas, 0, 0); compose();
    }
  } finally { if (V) { V.playing = false; $('vplay').textContent = '▶︎'; } }
}

// --- disegno delle forme -----------------------------------------------------------------
function screenK() { return V.W / $('vui').getBoundingClientRect().width; }   // pixel video per pixel schermo
function handlesV(s) {
  if (s.t === 'poly') return s.pts.map((p, i) => [p[0], p[1], i]);
  const k = s.t === 'ellipse' ? SQ : 1;
  return [[...rotP(s, s.rx * k, s.ry * k), 'size'], [...rotP(s, 0, -s.ry - 34 * screenK()), 'rot']];
}
function drawUI() {
  const x = V.uctx, k = screenK();
  x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, V.PW, V.PH);
  if (V.held) return;
  x.setTransform(V.sc, 0, 0, V.sc, 0, 0);
  V.covs.forEach((c, i) => {
    const s = shapeAt(c, V.t); if (!s) return;
    const on = i === V.sel, lw = 2 * k;
    x.lineWidth = lw; x.setLineDash(on ? [] : [lw * 3, lw * 3]);
    x.strokeStyle = on ? '#0a84ff' : 'rgba(255,255,255,.7)'; x.stroke(pathOf(s));
    if (!on) return;
    x.setLineDash([]);
    if (s.t === 'poly') for (const [mx, my] of midpoints(s)) {
      x.beginPath(); x.arc(mx, my, 8 * k, 0, Math.PI * 2); x.fillStyle = 'rgba(255,255,255,.9)'; x.fill();
      x.beginPath(); x.moveTo(mx - 4 * k, my); x.lineTo(mx + 4 * k, my); x.moveTo(mx, my - 4 * k); x.lineTo(mx, my + 4 * k);
      x.lineWidth = 2 * k; x.strokeStyle = '#0a84ff'; x.stroke();
    }
    for (const [hx, hy, h] of handlesV(s)) {
      if (h === 'rot') { const [tx, ty] = rotP(s, 0, -s.ry);
        x.beginPath(); x.moveTo(tx, ty); x.lineTo(hx, hy); x.strokeStyle = '#fff'; x.lineWidth = 1.5 * k; x.stroke(); }
      x.beginPath(); x.arc(hx, hy, 9 * k, 0, Math.PI * 2); x.fillStyle = h === 'rot' ? '#fff' : '#0a84ff'; x.fill();
      x.lineWidth = 2 * k; x.strokeStyle = h === 'rot' ? '#0a84ff' : '#fff'; x.stroke();
    }
  });
}
function snap() { V.hist.push(JSON.stringify(V.covs)); if (V.hist.length > 60) V.hist.shift(); }
function hitV(s, x, y) { return V.uctx.isPointInPath(pathOf(s), x * V.sc, y * V.sc); }   // il contesto ha la scala sc
function toVid(e) { const r = $('vui').getBoundingClientRect(); return [(e.clientX - r.left) * V.W / r.width, (e.clientY - r.top) * V.H / r.height]; }

let drag = null;
function onDown(e) {
  if (!V || V.busy) return;
  try { $('vstage').setPointerCapture(e.pointerId); } catch {}
  if (V.playing) V.playing = false;
  const [x, y] = toVid(e), tol = 28 * screenK(), t = V.t;
  const sc = V.sel >= 0 ? V.covs[V.sel] : null, s = sc && shapeAt(sc, t);
  if (s) {
    for (const [hx, hy, h] of handlesV(s))
      if (Math.hypot(x - hx, y - hy) < tol) { snap(); drag = { mode: 'handle', h, g: structuredClone(geomAt(sc, t)) }; return; }
    if (s.t === 'poly') for (const [mx, my, i] of midpoints(s))
      if (Math.hypot(x - mx, y - my) < tol) {
        snap(); const g = structuredClone(geomAt(sc, t)); g.pts.splice(i + 1, 0, [mx, my]);
        // i punti chiave devono avere lo stesso numero di vertici: si aggiunge il punto anche agli altri
        for (const q of sc.keys) if (q.g.pts.length === g.pts.length - 1) { const a = q.g.pts[i], b = q.g.pts[(i + 1) % q.g.pts.length]; q.g.pts.splice(i + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); }
        setKey(sc, t, g); drag = { mode: 'handle', h: i + 1, g }; compose(); return;
      }
  }
  for (let i = V.covs.length - 1; i >= 0; i--) { const si = shapeAt(V.covs[i], t);
    if (si && hitV(si, x, y)) { V.sel = i; snap(); drag = { mode: 'move', x, y, g: structuredClone(geomAt(V.covs[i], t)), moved: false }; syncControls(); compose(); return; } }
  snap();
  const g = V.mode === 'poly' ? { pts: [[x, y], [x, y], [x, y], [x, y]] } : { cx: x, cy: y, rx: 0, ry: 0, rot: 0 };
  V.covs.push({ shape: { t: V.mode, eff: def.eff, cols: def.cols, blur: def.blur }, keys: [{ t, g }], a: t, b: V.dur });
  V.sel = V.covs.length - 1; drag = { mode: 'new', x, y }; syncControls(); compose();
}
function onMove(e) {
  if (!drag || !V) return;
  const [x, y] = toVid(e), c = V.covs[V.sel], t = V.t;
  let g;
  if (drag.mode === 'new') {
    g = c.keys[0].g;
    if (g.pts) g.pts = [[drag.x, drag.y], [x, drag.y], [x, y], [drag.x, y]];
    else Object.assign(g, { cx: (x + drag.x) / 2, cy: (y + drag.y) / 2, rx: Math.abs(x - drag.x) / 2, ry: Math.abs(y - drag.y) / 2 });
  } else {
    if (drag.mode === 'move') { g = translated(drag.g, x - drag.x, y - drag.y); drag.moved = true; }
    else {
      g = structuredClone(drag.g); const s = { ...c.shape, ...g };
      if (typeof drag.h === 'number') g.pts[drag.h] = [x, y];
      else if (drag.h === 'rot') { let a = Math.atan2(y - g.cy, x - g.cx) + Math.PI / 2;
        const q = Math.round(a / (Math.PI / 2)) * (Math.PI / 2); g.rot = Math.abs(a - q) < 0.05 ? q : a; }
      else { const kk = s.t === 'ellipse' ? SQ : 1, [lx, ly] = toLocal(s, x, y);
        g.rx = Math.max(6, Math.abs(lx) / kk); g.ry = Math.max(6, Math.abs(ly) / kk); }
    }
    setKey(c, t, g);   // ogni correzione diventa un punto chiave in questo istante
  }
  compose();
}
function onUp() {
  if (!drag || !V) return;
  if (drag.mode === 'new') {
    const g = V.covs[V.sel].keys[0].g, k = screenK();
    const small = g.pts ? Math.hypot(g.pts[2][0] - g.pts[0][0], g.pts[2][1] - g.pts[0][1]) < 15 * k : g.rx < 8 * k || g.ry < 8 * k;
    if (small) { V.covs.pop(); V.hist.pop(); V.sel = -1; }
    else setHint('Forma aggiunta da qui alla fine · «Segui ▸» per farla seguire, «Finisci qui» per farla terminare');
  }
  if (drag.mode === 'move' && !drag.moved) V.hist.pop();
  drag = null; syncControls(); compose();
}

// --- inseguimento ---------------------------------------------------------------------------
// Si legge dal fotogramma decodificato solo la zona di ricerca attorno alla forma (luminosità),
// ridotta in modo che l'area seguita misuri ~40 px; poi si cerca la posizione più simile al modello
// (correlazione normalizzata) con rifinitura sotto il pixel e piccola correzione della scala.
// Si lavora nelle coordinate «codificate» del fotogramma: i video verticali dell'iPhone sono ruotati
// solo nei metadati, e le rotazioni di 90° conservano spostamenti e scale.
function frameMap(s) {
  const r = ((s.rotation || 0) % 360 + 360) % 360, cw = s.codedWidth, ch = s.codedHeight;
  const swap = r % 180 !== 0, kx = V.W / (swap ? ch : cw), ky = V.H / (swap ? cw : ch);
  return {
    cw, ch, swap,
    toC(x, y) { x /= kx; y /= ky; return r === 90 ? [y, ch - x] : r === 180 ? [cw - x, ch - y] : r === 270 ? [cw - y, x] : [x, y]; },
    toD(u, v) { const [x, y] = r === 90 ? [ch - v, u] : r === 180 ? [cw - u, ch - v] : r === 270 ? [v, cw - u] : [u, v]; return [x * kx, y * ky]; },
    sizeC(w, h) { return swap ? [h / ky, w / kx] : [w / kx, h / ky]; },
  };
}
let gbuf = null;
async function grayRegion(s, x0, y0, w, h, f) {   // zona [x0,y0,w,h] in coordinate codificate, ridotta di f
  const rect = { x: x0, y: y0, width: w, height: h };
  const size = s.allocationSize({ rect });
  if (!gbuf || gbuf.length < size) gbuf = new Uint8Array(size);
  const layout = await s.copyTo(gbuf, { rect });
  const gw = Math.floor(w / f), gh = Math.floor(h / f), g = new Float32Array(gw * gh);
  const { offset, stride } = layout[0], fmt = s.format || '';
  const yuv = /^(I4|NV)/.test(fmt), bgr = /^BGR/.test(fmt), inv = 1 / (f * f);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    let acc = 0;
    for (let b = 0; b < f; b++) { const row = offset + (j * f + b) * stride;
      for (let a = 0; a < f; a++) {
        if (yuv) acc += gbuf[row + i * f + a];
        else { const p = row + (i * f + a) * 4;
          acc += bgr ? gbuf[p + 2] * 0.299 + gbuf[p + 1] * 0.587 + gbuf[p] * 0.114 : gbuf[p] * 0.299 + gbuf[p + 1] * 0.587 + gbuf[p + 2] * 0.114; }
      } }
    g[j * gw + i] = acc * inv;
  }
  return { g, gw, gh };
}
function bilinear(G, gw, gh, x, y) {
  x = Math.min(gw - 1.001, Math.max(0, x)); y = Math.min(gh - 1.001, Math.max(0, y));
  const i = x | 0, j = y | 0, u = x - i, v = y - j, p = j * gw + i;
  return (G[p] * (1 - u) + G[p + 1] * u) * (1 - v) + (G[p + gw] * (1 - u) + G[p + gw + 1] * u) * v;
}
function patch(G, gw, gh, cx, cy, pw, ph, tw, th) {   // area centrata in (cx,cy) larga pw×ph → griglia tw×th, normalizzata
  const v = new Float32Array(tw * th); let m = 0;
  // la cella ridotta u ha il centro in u (coordinate continue): la griglia va da cx-(pw-pw/tw)/2 a cx+(pw-pw/tw)/2
  for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) {
    const val = bilinear(G, gw, gh, cx + (i - (tw - 1) / 2) * pw / tw, cy + (j - (th - 1) / 2) * ph / th);
    v[j * tw + i] = val; m += val; }
  m /= v.length; let s = 0;
  for (let i = 0; i < v.length; i++) { v[i] -= m; s += v[i] * v[i]; }
  s = Math.sqrt(s) || 1; for (let i = 0; i < v.length; i++) v[i] /= s;
  return v;
}
function nccInt(G, gw, T, tw, th, ox, oy) {   // correlazione con la finestra intera in (ox,oy)
  let sum = 0, sq = 0, dot = 0;
  for (let j = 0; j < th; j++) { let p = (oy + j) * gw + ox, q = j * tw;
    for (let i = 0; i < tw; i++, p++, q++) { const v = G[p]; sum += v; sq += v * v; dot += v * T[q]; } }
  const n = tw * th, varr = sq - sum * sum / n;
  return varr > 1e-6 ? dot / Math.sqrt(varr) : 0;   // T ha media 0 e norma 1
}
function matchIn(G, gw, gh, T, tw, th, px, py, sc0) {   // px,py: centro previsto (coord. ridotte)
  let best = -2, bx = 0, by = 0;
  const S = {};
  for (let oy = 0; oy + th <= gh; oy++) for (let ox = 0; ox + tw <= gw; ox++) {
    const sc = nccInt(G, gw, T, tw, th, ox, oy);
    S[oy * gw + ox] = sc;
    if (sc > best) { best = sc; bx = ox; by = oy; }
  }
  // rifinitura sotto il pixel (parabola). La finestra intera in ox copre le celle ox…ox+tw-1,
  // il cui centro (stessa convenzione di patch) è ox + (tw-1)/2.
  const at = (x, y) => S[y * gw + x] ?? best;
  const sub = (a, b, c) => { const d = a - 2 * b + c; return d < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / d)) : 0; };
  const cx = bx + (tw - 1) / 2 + sub(at(bx - 1, by), best, at(bx + 1, by)), cy = by + (th - 1) / 2 + sub(at(bx, by - 1), best, at(bx, by + 1));
  // scala: si confrontano tre ingrandimenti misurati allo stesso modo; serve un guadagno netto per cambiare
  const base = ncc(T, patch(G, gw, gh, cx, cy, tw, th, tw, th));
  let bs = 1, bsc = base;
  for (const s of [0.96, 1.04]) {
    const sc = ncc(T, patch(G, gw, gh, cx, cy, tw * s, th * s, tw, th));
    if (sc > bsc + 0.01) { bsc = sc; bs = s; }
  }
  return { score: best, cx, cy, s: bs };
}
function ncc(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

async function follow() {
  const c = V.covs[V.sel]; if (!c) return;
  if (V.busy) { V.stop = true; return; }
  V.busy = true; V.stop = false; V.playing = false; $('vfollow').textContent = 'Ferma ■'; $('vfollow').disabled = false;
  snap();
  const start = V.t, g0 = structuredClone(geomAt(c, start) || c.keys[0].g), s0 = { ...c.shape, ...g0 };
  const b0 = bboxFull(s0), c0 = [(b0[0] + b0[2]) / 2, (b0[1] + b0[3]) / 2];
  c.keys = c.keys.filter(q => q.t <= start + 0.5 / V.fps); c.a = Math.min(c.a, start); c.b = V.dur;
  const sink = new mb.VideoSampleSink(V.track);
  let map = null, box = null, box0w = 0, T = null, tw = 0, th = 0, f = 1, lost = 0, last = start, lastG = g0, n = 0;
  const gAt = () => {   // dalla posizione seguita alla geometria della forma (spostamento + scala)
    const [nx, ny] = map.toD(box.cx, box.cy), s = box.w / box0w;
    return g0.pts ? { pts: g0.pts.map(([px, py]) => [nx + (px - c0[0]) * s, ny + (py - c0[1]) * s]) }
      : { ...g0, cx: nx + (g0.cx - c0[0]) * s, cy: ny + (g0.cy - c0[1]) * s, rx: g0.rx * s, ry: g0.ry * s };
  };
  const t1 = performance.now();
  try {
    for await (const s of sink.samples(V.t0 + start)) {
      try {
        if (!V || V.stop) break;
        const t = s.timestamp - V.t0;
        if (!map) {
          map = frameMap(s);
          const [ux, uy] = map.toC(c0[0], c0[1]), [uw, uh] = map.sizeC(b0[2] - b0[0], b0[3] - b0[1]);
          box = { cx: ux, cy: uy, w: Math.max(8, uw), h: Math.max(8, uh) }; box0w = box.w;
          f = Math.max(1, Math.round(Math.max(box.w, box.h) / 40));
        }
        // zona di ricerca: l'area seguita più metà della sua grandezza per lato (movimenti veloci)
        const R = Math.max(12 * f, 0.5 * Math.max(box.w, box.h));
        const x0 = Math.max(0, Math.floor((box.cx - box.w / 2 - R) / 2) * 2), y0 = Math.max(0, Math.floor((box.cy - box.h / 2 - R) / 2) * 2);
        const x1 = Math.min(map.cw, Math.ceil((box.cx + box.w / 2 + R) / 2) * 2), y1 = Math.min(map.ch, Math.ceil((box.cy + box.h / 2 + R) / 2) * 2);
        const { g, gw, gh } = await grayRegion(s, x0, y0, x1 - x0, y1 - y0, f);
        // la cella ridotta u copre i pixel x0+u·f … x0+u·f+f-1: il suo centro è x0 + u·f + f/2
        const lx = (box.cx - x0 - f / 2) / f, ly = (box.cy - y0 - f / 2) / f;
        if (!T) {
          tw = Math.max(4, Math.round(box.w / f)); th = Math.max(4, Math.round(box.h / f));
          T = patch(g, gw, gh, lx, ly, tw, th, tw, th); continue;
        }
        if (gw < tw || gh < th) break;                  // uscita dall'inquadratura
        const m = matchIn(g, gw, gh, T, tw, th, lx, ly);
        if (m.score < 0.5) { if (++lost >= 4) break; continue; }   // perso: si ferma all'ultimo punto sicuro
        lost = 0; last = t;
        box = { cx: x0 + m.cx * f + f / 2, cy: y0 + m.cy * f + f / 2, w: box.w * m.s, h: box.h * m.s };
        if (m.s !== 1) { f = Math.max(1, Math.round(Math.max(box.w, box.h) / 40)); }
        if (m.score > 0.85 || m.s !== 1) {            // il modello si adatta lentamente (o subito se cambia scala)
          const { g: g2, gw: w2, gh: h2 } = m.s !== 1 ? await grayRegion(s, x0, y0, x1 - x0, y1 - y0, f) : { g, gw, gh };
          const ntw = Math.max(4, Math.round(box.w / f)), nth = Math.max(4, Math.round(box.h / f));
          const nT = patch(g2, w2, h2, (box.cx - x0 - f / 2) / f, (box.cy - y0 - f / 2) / f, box.w / f, box.h / f, ntw, nth);
          if (ntw === tw && nth === th && m.s === 1) {
            let ss = 0; for (let i = 0; i < T.length; i++) { T[i] = T[i] * 0.85 + nT[i] * 0.15; ss += T[i] * T[i]; }
            ss = Math.sqrt(ss) || 1; for (let i = 0; i < T.length; i++) T[i] /= ss;
          } else { T = nT; tw = ntw; th = nth; }
        }
        lastG = gAt();
        if (++n % 2 === 0) setKey(c, t, lastG);
        if (n % 8 === 0) { V.t = t; s.draw(V.fctx, 0, 0, V.PW, V.PH); compose();
          setHint(`Seguo la forma… ${fmt(t)} (tocca «Ferma ■» per interrompere)`); await new Promise(r => setTimeout(r)); }
      } finally { s.close(); }
    }
  } finally {
    if (V) {
      V.followMs = performance.now() - t1;
      setKey(c, last, lastG);
      const end = last >= V.dur - 1.5 / V.fps;
      c.b = end ? V.dur : last;
      V.busy = false; $('vfollow').textContent = 'Segui ▸';
      setHint(end ? 'Seguita fino alla fine. Scorri il video per controllare.'
        : `Seguita fino a ${fmt(last)}: lì l'area è cambiata troppo. Controlla, poi rimetti a posto la forma e premi di nuovo «Segui ▸».`);
      await show(last);
    }
  }
}

// --- comandi ------------------------------------------------------------------------------
function syncControls() {
  const t = V && V.sel >= 0 ? V.covs[V.sel].shape : def, eff = t.eff || 'mosaic';
  for (const b of $('veffects').children) b.classList.toggle('on', b.dataset.e === eff);
  const a = $('vamount');
  $('vamountRow').hidden = eff === 'black';
  if (eff === 'blur') { a.min = 1; a.max = 20; a.value = t.blur || 8; $('vamountL').textContent = 'Sfocatura'; }
  else { a.min = 10; a.max = 80; a.value = t.cols || 34; $('vamountL').textContent = 'Quadretti'; }
  $('vamountV').textContent = a.value;
}
function wire() {
  const st = $('vstage');
  st.addEventListener('pointerdown', onDown); st.addEventListener('pointermove', onMove);
  st.addEventListener('pointerup', onUp); st.addEventListener('pointercancel', onUp);
  st.addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('resize', () => V && (fit(), drawUI()));
  $('vplay').onclick = play;
  $('vprev').onclick = () => { V.playing = false; show(V.t - 1 / V.fps); };
  $('vnext').onclick = () => { V.playing = false; show(V.t + 1 / V.fps); };
  const tl = $('vtime');
  tl.oninput = () => { V.playing = false; V.scrubbing = true; show(+tl.value); };
  tl.onchange = () => { V.scrubbing = false; };
  $('vundo').onclick = () => { if (!V.hist.length) return; V.covs = JSON.parse(V.hist.pop()); V.sel = -1; syncControls(); compose(); };
  $('vdel').onclick = () => { if (V.sel < 0) return; snap(); V.covs.splice(V.sel, 1); V.sel = -1; syncControls(); compose(); };
  $('vstart').onclick = () => { const c = V.covs[V.sel]; if (!c || V.t >= c.b) return; snap();
    if (V.t < c.keys[0].t) c.keys[0] = { t: V.t, g: c.keys[0].g }; c.a = V.t; compose(); };
  $('vend').onclick = () => { const c = V.covs[V.sel]; if (!c || V.t <= c.a) return; snap(); c.b = V.t; compose(); };
  $('vfollow').onclick = follow;
  $('vmodes').onclick = e => { const m = e.target.dataset.m; if (!m) return; V.mode = m;
    for (const b of $('vmodes').children) b.classList.toggle('on', b.dataset.m === m); };
  $('veffects').onclick = e => { const v = e.target.dataset.e; if (!v) return;
    if (V.sel >= 0) { snap(); V.covs[V.sel].shape.eff = v; } def.eff = v; syncControls(); compose(); };
  let sliding = false;
  $('vamount').oninput = e => { const v = +e.target.value, t = V.sel >= 0 ? V.covs[V.sel].shape : def;
    if (V.sel >= 0 && !sliding) { snap(); sliding = true; }
    if ((t.eff || 'mosaic') === 'blur') { t.blur = v; def.blur = v; } else { t.cols = v; def.cols = v; }
    $('vamountV').textContent = v; compose(); };
  $('vamount').onchange = () => { sliding = false; };
  const o = $('vorig');
  o.addEventListener('pointerdown', e => { e.preventDefault(); V.held = true; o.classList.add('held'); compose(); });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) o.addEventListener(t, () => { if (!V?.held) return; V.held = false; o.classList.remove('held'); compose(); });
  o.addEventListener('contextmenu', e => e.preventDefault());
  $('vsave').onclick = exportVideo;
}

// --- esportazione: ogni fotogramma a piena risoluzione, audio copiato ------------------------
async function exportVideo() {
  if (V.busy) return;
  V.busy = true; V.playing = false; $('vsave').disabled = true;
  const W = V.W, H = V.H;
  const ring = [0, 1, 2].map(() => Object.assign(document.createElement('canvas'), { width: W, height: H }));
  const ctxs = ring.map(c => c.getContext('2d', { willReadFrequently: true }));
  const emask = Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d', { willReadFrequently: true });
  let n = 0, first = null;
  try {
    const output = new mb.Output({ format: new mb.Mp4OutputFormat(), target: new mb.BufferTarget() });
    const conv = await mb.Conversion.init({
      input: V.input, output, showWarnings: false,
      video: {
        codec: 'avc', quality: mb.QUALITY_HIGH, forceTranscode: true, allowTransformationMetadata: false,
        processedWidth: W, processedHeight: H,
        process: sample => {
          if (first === null) first = sample.timestamp;
          const i = n++ % ring.length, x = ctxs[i];
          sample.draw(x, 0, 0, W, H);
          applyEffects(x, W, H, 1, sample.timestamp - first, emask);   // stesso tempo dell'anteprima (0 = primo fotogramma)
          return ring[i];
        },
      },
    });
    if (!conv.isValid) throw new Error(conv.discardedTracks.map(d => d.reason).join(', ') || 'conversione non possibile');
    conv.onProgress = p => setHint(`Salvo il video… ${Math.round(p * 100)}% (tieni l'app aperta)`);
    const t1 = performance.now();
    await conv.execute();
    const blob = new Blob([output.target.buffer], { type: 'video/mp4' });
    setHint(`Video pronto in ${Math.round((performance.now() - t1) / 1000)} s.`);
    V.lastExport = blob;
    await deliver([new File([blob], V.name + '_mosaico.mp4', { type: 'video/mp4' })]);
  } catch (e) {
    console.error(e);
    setHint('Salvataggio non riuscito: ' + e.message);
  } finally { if (V) { V.busy = false; $('vsave').disabled = false; } }
}

// per le prove automatiche
export const _debug = () => V;
