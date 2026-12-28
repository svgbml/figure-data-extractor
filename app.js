'use strict';
// The screen. axes.js calculates, shapes.js reads a PDF, pixels.js reads a picture. kit.js supplies $, el, t, num, download, onFiles, seal, start.
const TOOLS = ['axis', 'points', 'line', 'bars', 'errors', 'hand', 'erase'], SLOTS = ['xa', 'xb', 'ya', 'yb'], RULER = 34;
let doc = null, sheet = null;      // an open PDF; the page that is shown to cut a figure from: { canvas, view, page }
let fig = null;                    // the figure: { canvas, img, vec: { shapes, words, e } | null, name }
let work = null;                   // what has been read: { x, y, tilt, series, active }
let tool = 'axis', slot = 'xa', all = true, chosen = -1, message = null, map = null, found = 'axesNone', foundAxis = 'x';
let past = [], view = { z: 1, x: 0, y: 0 }, cursor = null, drag = null, queued = false;
const blank = () => ({ x: { type: 'linear', a: null, b: null, va: null, vb: null, e: 1 }, y: { type: 'linear', a: null, b: null, va: null, vb: null, e: 1 }, tilt: false, series: [], active: -1 });
const series = () => work?.series[work.active] ?? null;
const base = () => (fig ? fig.canvas : sheet?.canvas);
const flat = () => work.y.type === 'names'; // bars and error bars lie down
const say = (...m) => { message = m; $('status').textContent = t(...m); };
const keep = () => { past.push(JSON.stringify(work)); if (past.length > 100) past.shift(); };

// ---------- opening ----------
const surface = (w, h) => { const c = el('canvas', { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) }); const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); return [c, g]; };
async function open(file) {
  const name = file.name || 'figure';
  try {
    if (/\.json$/i.test(name)) return await openWork(JSON.parse(await readText(file)));
    if (file.type === 'application/pdf' || /\.pdf$/i.test(name)) return await openPdf(new Uint8Array(await file.arrayBuffer()), name);
    doc = sheet = null;
    const [canvas, g] = await picture(file);
    useFigure(canvas, g, null, name);
    say('opened', { name });
  } catch (e) { say(e.name === 'PasswordException' ? 'locked' : 'openFail', { name }); }
}
async function picture(blob) {
  const image = new Image(), url = URL.createObjectURL(blob);
  try {
    image.src = url;
    await image.decode();
    let k = Math.min(1, 5000 / Math.max(image.naturalWidth, image.naturalHeight));
    if (/svg/.test(blob.type)) k = 2000 / Math.max(image.naturalWidth, image.naturalHeight);
    const [canvas, g] = surface(image.naturalWidth * k, image.naturalHeight * k);
    g.drawImage(image, 0, 0, canvas.width, canvas.height);
    return [canvas, g];
  } finally { URL.revokeObjectURL(url); }
}
async function openPdf(data, name) {
  const next = await pdfjsLib.getDocument({ data, verbosity: 0, useWasm: false, isEvalSupported: false, stopAtErrors: false }).promise;
  doc = { pdf: next, name };
  fig = work = null;
  const page = await next.getPage(1), v = page.getViewport({ scale: 1 });
  // A small single page is a figure by itself, not a page of a paper.
  if (next.numPages === 1 && v.width * v.height < 260000) { sheet = { page, view: v, number: 1 }; await cut([0, 0, v.width, v.height]); } else await showPage(1);
  say('opened', { name });
}
async function showPage(number) {
  const page = await doc.pdf.getPage(number), scale = 2, v = page.getViewport({ scale }), [canvas, g] = surface(v.width, v.height);
  await page.render({ canvas, canvasContext: g, viewport: v }).promise;
  fig = work = null;
  sheet = { page, view: v, canvas, number };
  render(); fit();
}
async function cut([x, y, w, h]) { // in points, from the top left corner of the page
  const s = Math.min(8, 2000 / Math.max(w, h)), viewport = sheet.page.getViewport({ scale: s, offsetX: -x * s, offsetY: -y * s }), [canvas, g] = surface(w * s, h * s);
  const list = await sheet.page.getOperatorList(), text = await sheet.page.getTextContent(), m = viewport.transform;
  const vec = { ...Shapes.crop(Shapes.read(list, pdfjsLib.OPS, m), Shapes.text(text.items, m), [0, 0, canvas.width, canvas.height]), e: 0.02 * s };
  await sheet.page.render({ canvas, canvasContext: g, viewport }).promise;
  useFigure(canvas, g, vec, doc.name);
}
function useFigure(canvas, g, vec, name) {
  fig = { canvas, vec, name, img: g.getImageData(0, 0, canvas.width, canvas.height) };
  work = blank(); past = []; chosen = -1; tool = 'axis'; slot = 'xa'; found = 'axesNone';
  if (vec) {
    const x = Shapes.axis(vec.shapes, vec.words, true), y = Shapes.axis(vec.shapes, vec.words, false);
    if (x) Object.assign(work.x, x);
    if (y) Object.assign(work.y, y);
    if (x && y) { found = 'axesAuto'; tool = 'points'; } else if (x || y) { found = 'axesHalf'; foundAxis = x ? 'y' : 'x'; work[foundAxis].type = 'names'; tool = 'points'; }
  }
  render(); fit();
}
async function openWork(saved) {
  if (saved?.tool !== TOOL.id || !/^data:image\/png;base64,/.test(saved.picture)) return say('noText');
  const [canvas, g] = await picture(new Blob([Uint8Array.from(atob(saved.picture.split(',')[1]), (c) => c.charCodeAt(0))], { type: 'image/png' }));
  doc = sheet = null;
  useFigure(canvas, g, saved.vec, saved.name);
  work = saved.work; found = 'axesReady'; tool = 'hand';
  $('source').value = saved.source ?? '';
  render();
  say('opened', { name: saved.name });
}

// ---------- axes ----------
function buildMap() {
  if (!work) { map = null; return; }
  const [x, y] = ['x', 'y'].map((k) => ({ ...work[k] }));
  if (!work.tilt) { // an upright figure: only the place along the axis counts
    if (x.a && x.b) x.b = [x.b[0], x.a[1]];
    if (y.a && y.b) y.b = [y.a[0], y.b[1]];
  }
  map = Axes.make(x, y);
}
function snapMark(p, axis) { // to a tick mark in the PDF, or to the middle of a dark line in the picture
  const k = axis === 'x' ? 0 : 1, reach = Math.max(3, 7 / view.z);
  if (fig.vec) {
    let best = null;
    for (const s of fig.vec.shapes) if (s.stroke && s.nodes.length === 2 && Math.abs(s.nodes[0][k] - s.nodes[1][k]) < 0.05) {
      const d = Math.abs(s.nodes[0][k] - p[k]), away = Math.max((k ? s.x0 : s.y0) - p[1 - k], p[1 - k] - (k ? s.x1 : s.y1), 0);
      if (d < reach && away < 3 * reach && (!best || d < best.d)) best = { d, at: s.nodes[0][k] };
    }
    if (best) { const q = [...p]; q[k] = best.at; return { p: q, e: 0.1 }; }
  }
  const { img } = fig, bg = Pixels.background(img), n = 4, c = Math.floor(p[k]), row = Math.floor(p[1 - k]), sums = [];
  for (let i = -n; i <= n; i++) {
    let s = 0;
    for (let j = -2; j <= 2; j++) { const x = k ? row + j : c + i, y = k ? c + i : row + j; if (x >= 0 && y >= 0 && x < img.width && y < img.height) { const q = 4 * (y * img.width + x); s += Pixels.apart([img.data[q], img.data[q + 1], img.data[q + 2]], bg); } }
    sums.push(s);
  }
  const low = Math.min(...sums), high = Math.max(...sums);
  if (high - low < 200) return { p, e: 1 };
  let top = sums.indexOf(high), a = 0, b = 0;
  for (let i = Math.max(0, top - 2); i <= Math.min(2 * n, top + 2); i++) { const v = Math.max(0, sums[i] - low - 0.15 * (high - low)); a += v; b += v * (c - n + i + 0.5); }
  const q = [...p]; q[k] = b / a;
  return { p: q, e: 0.5 };
}
function placeMark(name, p, snap = true) {
  const axis = work[name[0]], r = snap ? snapMark(p, name[0]) : { p, e: 1 };
  axis.each ??= axis.a ? { a: axis.e, b: axis.e } : {}; // how well each mark is placed
  axis[name[1]] = r.p;
  axis.each[name[1]] = r.e;
  axis.e = Math.max(...Object.values(axis.each));
  found = 'axesReady';
}

// ---------- values ----------
function barPoint(box) { // the end that shows the value: the one farthest from zero
  const [x0, y0, x1, y1] = box;
  if (flat()) {
    let far = x1;
    if (map && work.x.type === 'linear') { const zero = work.x.a[0] + map.X.share(0) * map.u[0]; if (Math.abs(x0 - zero) > Math.abs(x1 - zero)) far = x0; }
    return { x: far, y: (y0 + y1) / 2 };
  }
  let far = y0;
  if (map && work.y.type === 'linear') { const zero = work.y.a[1] + map.Y.share(0) * map.v[1]; if (Math.abs(y1 - zero) > Math.abs(y0 - zero)) far = y1; }
  return { x: (x0 + x1) / 2, y: far };
}
function sample(s) { // from the traced line to points
  const nodes = s.nodes, e = s.how === 'pdf' ? s.e : 0.5, steep = (i) => { const a = nodes[Math.max(0, i - 2)], b = nodes[Math.min(nodes.length - 1, i + 2)]; return a[0] === b[0] ? 0 : Math.abs((b[1] - a[1]) / (b[0] - a[0])); };
  const point = (x, y, i) => ({ x, y, e, ey: s.how === 'pdf' ? e : Math.min(e * Math.hypot(1, steep(i)), 20), h: 0, w: 0, lo: null, hi: null, how: s.how });
  if (s.pick === 'all') { s.pts = nodes.map(([x, y], i) => point(x, y, i)); return; }
  const share = map && work.x.type !== 'names' ? nodes.map((n) => (Axes.forward[work.x.type](map.X.value(n)))) : nodes.map((n) => n[0]), first = share[0], last = share.at(-1), at = [];
  const want = Kit.number(s.amount ?? '');
  if (s.pick === 'step' && want > 0 && map && work.x.type !== 'names') {
    const log = work.x.type === 'log', step = work.x.type === 'date' ? want * 864e5 : want, [lo, hi] = [first, last].map((v) => (log ? 10 ** v : v)).sort((a, b) => a - b);
    const from = work.x.type === 'date' ? work.x.va : 0; // dates count from the first mark
    for (let k = Math.ceil((lo - from) / step - 1e-6); from + k * step <= hi + step * 1e-6 && at.length < 5000; k++) if (!log || k > 0) at.push(log ? Math.log10(k * step) : from + k * step);
  } else { const n = Math.max(2, Math.min(5000, Math.round(want ?? 50))); for (let i = 0; i < n; i++) at.push(first + (last - first) * i / (n - 1)); }
  s.pts = [];
  let i = 0;
  for (const v of at) {
    while (i < nodes.length - 2 && (share[i + 1] - v) * Math.sign(last - first) < 0) i++;
    const d = share[i + 1] - share[i], f = d ? Math.max(-0.5, Math.min(1.5, (v - share[i]) / d)) : 0;
    s.pts.push(point(nodes[i][0] + f * (nodes[i + 1][0] - nodes[i][0]), nodes[i][1] + f * (nodes[i + 1][1] - nodes[i][1]), i));
  }
}
function refresh() { // after a change of the axes
  buildMap();
  for (const s of work?.series ?? []) {
    if (s.nodes) sample(s);
    for (const p of s.pts) if (p.box) Object.assign(p, barPoint(p.box));
  }
}
function valuesOf(p) {
  const at = [p.x, p.y], along = flat() ? 'X' : 'Y', side = map?.[along], k = flat() ? 0 : 1;
  const x = map?.X.value(at) ?? null, y = map?.Y.value(at) ?? null, ex = map?.X.error(at, p.e) ?? null, ey = map?.Y.error(at, p.ey ?? p.e) ?? null;
  const end = (v) => { if (v === null || !side) return null; const q = [...at]; q[k] = v; return side.value(q); };
  const main = flat() ? x : y, err = flat() ? ex : ey, ends = [end(p.lo), end(p.hi)].filter((v) => v !== null).sort((a, b) => a - b);
  let lo = null, hi = null;
  for (const v of ends) if (v < main) lo = v; else hi = v;
  const halves = [lo === null ? null : main - lo, hi === null ? null : hi - main].filter((v) => v !== null);
  const half = halves.length ? halves.reduce((a, b) => a + b) / halves.length : null;
  // Uneven: more than reading errors can explain.
  const uneven = (halves.length < 2 && ends.length === 2) || halves.length === 2 && Math.abs(halves[0] - halves[1]) > Math.max(4 * err, 0.02 * half);
  return { x, y, ex, ey, lo, hi, half, uneven, err, check: !!p.unsure || uneven };
}
const show = (axis, v, e) => (v === null ? '' : work[axis].type === 'date' ? new Date(v).toISOString().slice(0, 10) : num(Axes.rounded(v, e), 12));
const showError = (axis, e) => (e === null ? '' : work[axis].type === 'date' ? `${num(e / 864e5, 1)} d` : num(Number(e.toPrecision(2)), 12));

// ---------- reading ----------
function newSeries(props) {
  const s = { name: t('seriesNew', { n: work.series.length + 1 }), pts: [], kind: 'unknown', n: null, how: null, ...props };
  if (series() && !series().pts.length && !series().nodes) { work.series[work.active] = { ...s, name: series().name }; } else { work.series.push(s); work.active = work.series.length - 1; }
  chosen = -1;
  return series();
}
function inside(p) { // legends and texts far outside the axes do not belong to the data
  if (!map) return true;
  const ok = (S, type) => { if (type === 'names') return true; const k = (S === 'X' ? map.X : map.Y); const v = k.share(k.value([p.x, p.y])); return v > -0.35 && v < 1.35; };
  return ok('X', work.x.type) && ok('Y', work.y.type);
}
function wordBelow(box) {
  if (!fig.vec) return '';
  const lying = flat(), c = lying ? (box[1] + box[3]) / 2 : (box[0] + box[2]) / 2, wide = lying ? box[3] - box[1] : box[2] - box[0], k = lying ? 1 : 0;
  const axis = lying ? work.x : work.y, marks = [axis.a, axis.b].filter(Boolean).map((q) => q[1 - k]); // names stand outside the marks of the other axis
  const w = fig.vec.words.filter((q) => Math.abs(q.mid[k] - c) < 0.6 * wide && (lying ? q.mid[0] < Math.min(box[0], ...marks) : q.mid[1] > Math.max(box[3], ...marks))).sort((a, b) => (lying ? b.mid[0] - a.mid[0] : a.mid[1] - b.mid[1]))[0];
  return w?.str ?? '';
}
function read(p) {
  const one = !all, size = Math.max(fig.canvas.width, fig.canvas.height), reach = Math.max(6, 9 / view.z);
  let r = null, how = 'pdf';
  if (tool === 'line') {
    r = fig.vec && Shapes.curve(fig.vec.shapes, p, size, reach);
    if (!r) { how = 'pixels'; r = Pixels.curve(fig.img, p); }
    if (!r) return say('nothing');
    keep();
    newSeries({ nodes: r.nodes, how, e: fig.vec?.e, pick: how === 'pdf' && !r.curved && r.nodes.length < 1500 ? 'all' : 'count', amount: '50' });
    refresh();
    say(r.curved ? 'smooth' : how === 'pdf' ? 'foundPdf' : 'foundPixels', { n: series().pts.length });
    return render();
  }
  let pts = [];
  if (tool === 'points') {
    r = fig.vec && Shapes.points(fig.vec.shapes, fig.vec.words, p, size, fig.vec.e, one);
    if (!r) { how = 'pixels'; r = Pixels.points(fig.img, p, { one }); }
    pts = (r?.points ?? []).filter(inside).map((q) => ({ lo: null, hi: null, how, name: work.x.type === 'names' || flat() ? wordBelow([q.x - 15, q.y - 15, q.x + 15, q.y + 15]) : '', ...q }));
  } else {
    r = fig.vec && Shapes.bars(fig.vec.shapes, p, !flat(), size, one);
    if (!r) { how = 'pixels'; r = Pixels.bars(fig.img, p, !flat(), { one }); }
    pts = (r?.boxes ?? []).map((box) => ({ box, ...barPoint(box), e: how === 'pdf' ? fig.vec.e : 1, h: 0, w: 0, lo: null, hi: null, how, name: wordBelow(box) })).filter(inside);
  }
  if (!pts.length) return say('nothing');
  keep();
  if (one && series() && !series().nodes) {
    const s = series();
    for (const q of pts) if (!s.pts.some((o) => Math.hypot(o.x - q.x, o.y - q.y) < 1)) s.pts.push(q);
    s.colour ??= r.colour;
    sortPoints(s);
  } else newSeries({ pts, how, colour: r.colour, bars: tool === 'bars' });
  markLegend(pts);
  if (how === 'pdf') findErrors(true);
  say(how === 'pdf' ? 'foundPdf' : 'foundPixels', { n: pts.length });
  render();
}
function markLegend(pts) { // a marker with text right next to it is probably the one in the legend
  const near = fig.vec ? pts.filter((q) => fig.vec.words.some((w) => w.at[0] > q.x && w.at[0] - q.x < 4 * w.size && Math.abs(w.mid[1] - q.y) < 0.4 * w.size)) : [];
  if (near.length < pts.length / 3) for (const q of near) q.unsure = 'legend';
}
const sortPoints = (s) => { const k = flat() ? 'y' : 'x', sel = s.pts[chosen]; s.pts.sort((a, b) => a[k] - b[k]); chosen = s.pts.indexOf(sel); };
function findErrors(quiet) {
  const s = series();
  if (!s?.pts.length || s.nodes) return quiet || say('needSeries');
  const upright = !flat(), limit = 0.85 * (upright ? fig.canvas.height : fig.canvas.width), hits = [];
  // In a PDF, lines as long as the axis are grid lines.
  const ends = s.pts.map((p) => {
    const w = fig.vec && Shapes.whisker(fig.vec.shapes, p, upright, s.colour, map ? 0.97 * Math.hypot(...(upright ? map.v : map.u)) : limit);
    if (w || (fig.vec && p.how === 'pdf')) return w;
    const [lo, hi] = [-1, 1].map((d) => Pixels.whisker(fig.img, p, upright, d, limit / 2, p.box && (d > 0) === (upright ? p.y === p.box[1] : p.x === p.box[0]) ? s.colour : null));
    return lo !== null || hi !== null ? [lo, hi] : null;
  });
  const n = ends.filter(Boolean).length;
  if (quiet ? n < s.pts.length / 2 : !n) return quiet || say('noErrors');
  if (!quiet) keep();
  s.pts.forEach((p, i) => { if (ends[i]) [p.lo, p.hi] = ends[i]; });
  if (!quiet) { say('foundErrors', { n, all: s.pts.length }); render(); }
}
const nearest = (p, list = series()?.pts ?? []) => list.map((q, i) => [Math.hypot(q.x - p[0], q.y - p[1]), i]).sort((a, b) => a[0] - b[0])[0];
function setError(p) {
  const s = series(), k = flat() ? 1 : 0, along = 1 - k;
  if (!s?.pts.length) return say('needSeries');
  const i = s.pts.map((q, j) => [Math.abs([q.x, q.y][k] - p[k]) * 10 + Math.abs([q.x, q.y][along] - p[along]), j]).sort((a, b) => a[0] - b[0])[0][1], q = s.pts[i];
  keep();
  q[p[along] < [q.x, q.y][along] ? 'lo' : 'hi'] = p[along];
  chosen = i;
  render();
}

// ---------- the picture ----------
const canvas = $('view'), ctx = canvas.getContext('2d'), css = (v) => getComputedStyle(document.body).getPropertyValue(v).trim();
const toScreen = (p) => [p[0] * view.z + view.x, p[1] * view.z + view.y], toFigure = (s) => [(s[0] - view.x) / view.z, (s[1] - view.y) / view.z];
function fit() {
  const b = base(), r = canvas.getBoundingClientRect(), left = fig ? RULER : 0;
  if (!b || !r.width) return;
  view.z = Math.min((r.width - left - 24) / b.width, (r.height - left - 24) / b.height, 4);
  view.x = left + (r.width - left - b.width * view.z) / 2; view.y = (r.height - left - b.height * view.z) / 2;
  draw();
}
function zoom(k, at) {
  const r = canvas.getBoundingClientRect(), s = at ?? [r.width / 2, r.height / 2], p = toFigure(s);
  view.z = Math.max(0.05, Math.min(40, view.z * k));
  view.x = s[0] - p[0] * view.z; view.y = s[1] - p[1] * view.z;
  draw();
}
function draw() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; paint(); }); } }
function paint() {
  const r = canvas.getBoundingClientRect(), dpr = devicePixelRatio || 1, b = base();
  if (!b || !r.width) return;
  if (canvas.width !== Math.round(r.width * dpr) || canvas.height !== Math.round(r.height * dpr)) { canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, r.width, r.height);
  ctx.imageSmoothingEnabled = view.z < 3; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(b, view.x, view.y, b.width * view.z, b.height * view.z);
  const mark = '#c4006a', other = '#0a6cff';
  const line = (pts, colour, w = 1.6) => { for (const [c, k] of [['#fff', w + 2], [colour, w]]) { ctx.strokeStyle = c; ctx.lineWidth = k; ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); } };
  if (fig) {
    work.series.forEach((s, j) => {
      const on = j === work.active, colour = on ? mark : other;
      if (s.nodes) line(s.nodes.map(toScreen), colour, on ? 1.4 : 1);
      s.pts.forEach((p, i) => {
        const [x, y] = toScreen([p.x, p.y]), picked = on && i === chosen, k = flat() ? 0 : 1;
        for (const v of [p.lo, p.hi]) if (v !== null) { const q = [p.x, p.y]; q[k] = v; const [a, c] = toScreen(q); line([[x, y], [a, c]], colour, 1.2); line(k ? [[a - 5, c], [a + 5, c]] : [[a, c - 5], [a, c + 5]], colour, 1.6); }
        if (s.nodes && s.pts.length > 150 && !picked) return;
        ctx.beginPath(); ctx.arc(x, y, picked ? 7 : s.nodes ? 3 : 4.5, 0, 7);
        ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.stroke();
        ctx.setLineDash(p.unsure ? [3, 2] : []); ctx.lineWidth = 2; ctx.strokeStyle = colour; ctx.stroke(); ctx.setLineDash([]);
        if (picked) { ctx.fillStyle = colour; ctx.fill(); }
      });
    });
    if (tool === 'axis') for (const name of SLOTS) {
      const p = work[name[0]][name[1]];
      if (!p || work[name[0]].type === 'names') continue;
      const [x, y] = toScreen(p), across = name[0] === 'x';
      line(across ? [[x, y - 22], [x, y + 22]] : [[x - 22, y], [x + 22, y]], mark, name === slot ? 3 : 1.8);
    }
    rulers(r);
  }
  if (drag?.box) { const [a, c] = [toScreen(drag.from), toScreen(drag.to)]; ctx.fillStyle = 'rgba(255,212,58,.28)'; ctx.fillRect(a[0], a[1], c[0] - a[0], c[1] - a[1]); line([a, [c[0], a[1]], c, [a[0], c[1]], a], mark); }
  paintLoupe();
}
// Round values that fit between lo and hi: [value, long mark?, text?]
function ticks(type, lo, hi, room) {
  if (lo > hi) [lo, hi] = [hi, lo];
  const out = [], many = Math.max(2, room);
  if (type === 'log') {
    for (let d = Math.floor(Math.log10(lo)); d <= Math.log10(hi) && out.length < 400; d++) for (let k = 1; k < 10; k++) { const v = k * 10 ** d; if (v >= lo && v <= hi) out.push([v, k === 1, k === 1 || (Math.log10(hi / lo) < 1.2 && [2, 5].includes(k))]); }
    return out;
  }
  if (type === 'date') {
    const day = 864e5, steps = [[1, 'd'], [7, 'd'], [1, 'm'], [3, 'm'], [1, 'y'], [2, 'y'], [5, 'y'], [10, 'y'], [50, 'y'], [100, 'y'], [500, 'y']], size = { d: day, m: 30 * day, y: 365 * day }, [n, u] = steps.find(([k, q]) => (hi - lo) / (k * size[q]) <= many) ?? steps.at(-1), from = new Date(lo);
    if (u === 'd') for (let v = Math.ceil(lo / (n * day)) * n * day; v <= hi; v += n * day) out.push([v, true, true]);
    else for (let y = from.getUTCFullYear(), m = u === 'm' ? Math.floor(from.getUTCMonth() / n) * n : 0, k = 0; k < 500; k++) { if (u === 'y') y = k ? y + n : Math.floor(y / n) * n; const v = new Date(0).setUTCFullYear(y, m, 1); if (v > hi) break; if (v >= lo) out.push([v, true, true]); if (u === 'm') { m += n; if (m > 11) { m -= 12; y++; } } }
    return out;
  }
  const raw = (hi - lo) / many, ten = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].find((k) => k * ten >= raw) * ten, small = step / 10;
  for (let k = Math.ceil(lo / small); k * small <= hi && out.length < 1000; k++) out.push([k * small, k % 10 === 0 || k % 5 === 0, k % 10 === 0]);
  return out;
}
function rulers(r) {
  ctx.fillStyle = '#ffd43a';
  ctx.fillRect(0, 0, RULER, r.height); ctx.fillRect(0, r.height - RULER, r.width, RULER);
  ctx.strokeStyle = ctx.fillStyle = '#1d1a08'; ctx.lineWidth = 1; ctx.font = `13px ${css('--face')}`;
  const c = cursor && toScreen(cursor);
  if (map) for (const k of [0, 1]) {
    const axis = work[k ? 'y' : 'x'], side = k ? map.Y : map.X, dir = k ? map.v : map.u;
    if (axis.type === 'names') continue;
    // Along the ruler: the values that the axis has at the edge of the window.
    const long = k ? r.height - RULER : r.width - RULER, from = k ? 0 : RULER, start = toScreen(axis.a)[k], len = dir[k] * view.z;
    const at = (s) => { const f = Axes.forward[axis.type], a = f(axis.va), d = f(axis.vb) - a; return Axes.back[axis.type](a + (s - start) / len * d); };
    const lo = at(from), hi = at(from + long);
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo === hi) continue;
    for (const [v, tall, label] of ticks(axis.type, lo, hi, long / (axis.type === 'date' ? 95 : 75))) {
      const s = start + side.share(v) * len, size = tall ? 11 : 6;
      ctx.beginPath();
      if (k) { ctx.moveTo(RULER, s); ctx.lineTo(RULER - size, s); } else { ctx.moveTo(s, r.height - RULER); ctx.lineTo(s, r.height - RULER + size); }
      ctx.stroke();
      if (!label) continue;
      const text = axis.type === 'date' ? new Date(v).toISOString().slice(0, 10) : Math.abs(v) >= 1e5 || (v && Math.abs(v) < 1e-4) ? v.toExponential(0) : num(Number(v.toPrecision(10)), 8);
      ctx.save();
      if (k) { ctx.translate(15, s); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; if (s > 14 && s < long - 14) ctx.fillText(text, 0, -3); } else { ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; if (s > RULER + 12 && s < r.width - 12) ctx.fillText(text, s, r.height - 6); }
      ctx.restore();
    }
  }
  if (c) { ctx.strokeStyle = '#c4006a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, c[1]); ctx.lineTo(RULER, c[1]); ctx.moveTo(c[0], r.height - RULER); ctx.lineTo(c[0], r.height); ctx.stroke(); }
  ctx.fillStyle = '#ffd43a'; ctx.fillRect(0, r.height - RULER, RULER, RULER);
}
function paintLoupe() {
  const c = $('loupe'), g = c.getContext('2d'), n = c.width, z = Math.max(8, 2 * view.z * 2);
  g.fillStyle = '#fff'; g.fillRect(0, 0, n, n);
  if (fig && cursor) {
    g.imageSmoothingEnabled = false;
    g.drawImage(fig.canvas, n / 2 - cursor[0] * z, n / 2 - cursor[1] * z, fig.canvas.width * z, fig.canvas.height * z);
    g.strokeStyle = '#c4006a'; g.lineWidth = 2; g.beginPath(); g.moveTo(n / 2, 0); g.lineTo(n / 2, n / 2 - 10); g.moveTo(n / 2, n / 2 + 10); g.lineTo(n / 2, n); g.moveTo(0, n / 2); g.lineTo(n / 2 - 10, n / 2); g.moveTo(n / 2 + 10, n / 2); g.lineTo(n, n / 2); g.stroke();
  }
  for (const [id, k, axis] of [['atX', 'X', 'x'], ['atY', 'Y', 'y']]) $(id).textContent = map && cursor && work[axis].type !== 'names' ? show(axis, map[k].value(cursor), map[k].error(cursor, 0.5 / Math.max(1, view.z))) : '–';
}

// ---------- mouse, touch and keys ----------
const pointers = new Map();
const spot = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
function grab(p) { // what the hand can take hold of
  const reach = 9 / view.z, s = series();
  if (tool === 'axis') { const n = SLOTS.map((name) => { const q = work[name[0]][name[1]]; if (!q || work[name[0]].type === 'names') return null; const k = name[0] === 'x' ? 0 : 1; return Math.abs(q[k] - p[k]) < reach && Math.abs(q[1 - k] - p[1 - k]) < 25 / view.z ? name : null; }).find(Boolean); return n ? { mark: n } : null; }
  if (tool !== 'hand' || !s || s.nodes) return null;
  const k = flat() ? 0 : 1;
  for (const [i, q] of s.pts.entries()) for (const end of ['lo', 'hi']) if (q[end] !== null) { const c = [q.x, q.y]; c[k] = q[end]; if (Math.hypot(c[0] - p[0], c[1] - p[1]) < reach) return { point: i, end }; }
  const n = nearest(p);
  return n && n[0] < reach ? { point: n[1] } : null;
}
canvas.addEventListener('pointerdown', (e) => {
  if (!base()) return;
  canvas.setPointerCapture(e.pointerId);
  const s = spot(e), p = toFigure(s);
  pointers.set(e.pointerId, s);
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; drag = { pinch: Math.hypot(a[0] - b[0], a[1] - b[1]) }; return; }
  cursor = p;
  const held = fig && e.button === 0 ? grab(p) : null;
  drag = { start: s, from: p, to: p, button: e.button, box: e.button === 0 && !held && (!fig || tool === 'erase'), ...held, before: held ? JSON.stringify(work) : null };
  if (held && 'point' in held) chosen = held.point;
  draw();
});
canvas.addEventListener('pointermove', (e) => {
  const s = spot(e), p = toFigure(s);
  if (pointers.has(e.pointerId)) {
    const old = pointers.get(e.pointerId);
    pointers.set(e.pointerId, s);
    if (drag?.pinch) { const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); view.x += (s[0] - old[0]) / 2; view.y += (s[1] - old[1]) / 2; zoom(d / drag.pinch, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); drag.pinch = d; return; }
    if (drag) {
      drag.moved ||= Math.hypot(s[0] - drag.start[0], s[1] - drag.start[1]) > 4;
      drag.to = p;
      if (drag.moved) {
        if (drag.mark) { placeMark(drag.mark, p, false); refresh(); renderPanel(); }
        else if ('point' in drag) movePoint(series().pts[drag.point], p, drag.end);
        else if (!drag.box) { view.x += s[0] - old[0]; view.y += s[1] - old[1]; }
      }
    }
  }
  cursor = toFigure(s);
  draw();
});
function movePoint(q, p, end) {
  if (end) q[end] = p[flat() ? 0 : 1];
  else { [q.x, q.y] = p; delete q.box; delete q.unsure; delete q.ey; q.how = 'hand'; q.e = 1; }
}
const letGo = async (e) => {
  pointers.delete(e.pointerId);
  const d = drag;
  if (!d || d.pinch) { if (!pointers.size) drag = null; return; }
  drag = null;
  if (e.type === 'pointercancel') { if (d.before) { work = JSON.parse(d.before); refresh(); render(); } return draw(); }
  if (d.before && d.moved) { past.push(d.before); if (d.mark) { placeMark(d.mark, d.to); refresh(); focusValue(d.mark); } else sortPoints(series()); return render(); }
  if (!fig) {
    const [x0, x1] = [d.from[0], d.to[0]].sort((a, b) => a - b), [y0, y1] = [d.from[1], d.to[1]].sort((a, b) => a - b), s = 2, b = sheet.canvas;
    const box = [Math.max(0, x0), Math.max(0, y0), Math.min(b.width, x1), Math.min(b.height, y1)];
    if (d.moved && box[2] - box[0] > 40 && box[3] - box[1] > 40) await cut([box[0] / s, box[1] / s, (box[2] - box[0]) / s, (box[3] - box[1]) / s]);
    return draw();
  }
  if (tool === 'erase' && series()) {
    const s = series(), [x0, x1] = [d.from[0], d.to[0]].sort((a, b) => a - b), [y0, y1] = [d.from[1], d.to[1]].sort((a, b) => a - b), n = nearest(d.from);
    const gone = d.moved ? s.pts.filter((p) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) : n && n[0] < 12 / view.z ? [s.pts[n[1]]] : [];
    if (gone.length) {
      keep();
      if (s.nodes) { s.nodes = s.nodes.filter((p) => !(p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1)); if (s.nodes.length > 1) sample(s); else { delete s.nodes; s.pts = []; } } else s.pts = s.pts.filter((p) => !gone.includes(p));
      chosen = -1;
    }
    return render();
  }
  if (d.moved || d.button !== 0) return draw();
  const p = d.from;
  if (tool === 'axis') {
    if (d.mark && work[slot[0]][slot[1]]) { slot = d.mark; focusValue(slot); return render(); } // a click on a mark that is already there selects it
    if (work[slot[0]].type === 'names') return; keep(); placeMark(slot, p); refresh(); focusValue(slot); const free = SLOTS.find((n) => !work[n[0]][n[1]] && work[n[0]].type !== 'names'); if (free) slot = free; render();
  }
  else if (tool === 'errors') setError(p);
  else if (tool === 'hand') {
    if (d.before) return render(); // only selected
    keep();
    if (!series() || series().nodes) newSeries({});
    const q = { x: p[0], y: p[1], e: 1, h: 0, w: 0, lo: null, hi: null, how: 'hand' };
    series().pts.push(q); chosen = series().pts.length - 1; sortPoints(series()); render();
  } else read(p);
};
canvas.addEventListener('pointerup', letGo);
canvas.addEventListener('pointercancel', letGo);
canvas.addEventListener('pointerleave', () => { if (!drag) { cursor = null; draw(); } });
canvas.addEventListener('wheel', (e) => { if (!base()) return; e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), spot(e)); }, { passive: false });
canvas.addEventListener('keydown', (e) => {
  const s = series(), q = s?.pts[chosen], step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (e.key === '+' || e.key === '=') zoom(1.25); else if (e.key === '-') zoom(0.8);
  else if (q && !s.nodes && step) { e.preventDefault(); keep(); const k = e.shiftKey ? 5 : 0.5; movePoint(q, [q.x + step[0] * k, q.y + step[1] * k]); cursor = [q.x, q.y]; render(); }
  else if (q && !s.nodes && (e.key === 'Delete' || e.key === 'Backspace')) { keep(); s.pts.splice(chosen, 1); chosen = -1; render(); }
});
addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !/^(INPUT|SELECT)$/.test(document.activeElement.tagName)) { e.preventDefault(); undo(); } });
addEventListener('paste', async (e) => { const f = [...e.clipboardData.files].find((q) => /^image\/|pdf$/.test(q.type)); if (f) { e.preventDefault(); seal(); await open(f); } });
new ResizeObserver(() => draw()).observe($('stage'));
function undo() { if (!past.length) return; work = JSON.parse(past.pop()); chosen = -1; refresh(); render(); }

// ---------- the panel ----------
const valueText = (axis, v) => (v === null || !Number.isFinite(v) ? '' : axis.type === 'date' ? new Date(v).toISOString().slice(0, 10) : lang === 'nl' ? String(v).replace('.', ',') : String(v));
const focusValue = (name) => setTimeout(() => { const i = $('axes').querySelector(`[data-slot=${name}]`); if (matchMedia('(hover: hover)').matches) { i?.focus(); i?.select(); } });
function buildAxes() { // only when the kind of axis or the language changes, so that typing is not disturbed
  $('axes').replaceChildren(...['x', 'y'].map((k) => {
    const axis = work[k], type = el('select', { ariaLabel: t('typeOf', { axis: k }) }, ...['linear', 'log', 'date', 'names'].map((v) => el('option', { value: v, selected: axis.type === v }, t('type_' + v))));
    type.onchange = () => { keep(); if ((axis.type === 'date') !== (type.value === 'date')) axis.va = axis.vb = null; axis.type = type.value; if (axis.type === 'names' && slot[0] === k) slot = k === 'x' ? 'ya' : 'xa'; refresh(); buildAxes(); render(); };
    return el('div', { className: 'axis' }, el('b', {}, k), type, ...['a', 'b'].map((end) => {
      const name = k + end, input = el('input', { type: axis.type === 'date' ? 'date' : 'text', inputMode: 'decimal', value: valueText(axis, axis['v' + end]), ariaLabel: t('valueOf', { slot: t('slot_' + name) }), hidden: axis.type === 'names' }), button = el('button', { type: 'button', hidden: axis.type === 'names', title: t('slot_' + name) });
      input.dataset.slot = name; button.dataset.place = name;
      input.oninput = () => { const v = axis.type === 'date' ? input.valueAsNumber : Kit.number(input.value); work[k]['v' + end] = Number.isFinite(v) && v !== null ? v : null; found = 'axesReady'; refresh(); renderPanel(); draw(); };
      button.onclick = () => { tool = 'axis'; slot = name; render(); };
      return el('div', { className: 'slot' }, button, input);
    }));
  }));
}
function renderPanel() {
  $('axes').querySelectorAll('[data-place]').forEach((b) => { const n = b.dataset.place; b.textContent = t(work[n[0]][n[1]] ? 'placed' : 'place', { n: n[1] === 'a' ? 1 : 2 }); b.setAttribute('aria-pressed', tool === 'axis' && slot === n); });
  const wrong = ['x', 'y'].map((k) => [k, Axes.problem(work[k])]).find(([, v]) => v), both = work.x.type === 'names' && work.y.type === 'names';
  $('axesState').textContent = both ? t('problem_names') : !wrong ? t(found === 'axesNone' ? 'axesReady' : found, { axis: foundAxis }) : found === 'axesReady' ? t('problem_' + wrong[1], { axis: wrong[0] }) : t(found, { axis: foundAxis });
  $('axesState').className = both || wrong ? 'warn' : '';
  const s = series();
  $('one').hidden = !s;
  if (!s) return;
  $('sampleBox').hidden = !s.nodes;
  $('errorBox').hidden = !!s.nodes;
  $('sampleN').hidden = s.pick === 'all';
  const names = work.x.type === 'names' || work.y.type === 'names', along = flat() ? 'x' : 'y', vals = s.pts.map(valuesOf), bars = vals.some((v) => v.half !== null);
  $('headX').textContent = names ? t('nameHead') : 'x';
  $('headY').textContent = along;
  $('headBar').hidden = !bars;
  const sds = vals.map((v) => (v.uneven ? null : Axes.sd(v.half, s.kind, s.n))), withSd = sds.some((v) => v !== null);
  $('headSd').hidden = !withSd;
  const unsure = vals.filter((v, i) => v.check && s.pts[i].unsure !== 'legend').length;
  $('note').textContent = [s.pts.some((p) => p.unsure === 'legend') ? t('noteLegend') : '', unsure ? t('noteUnsure', { n: unsure }) : '', bars && s.kind !== 'unknown' && vals.some((v) => v.uneven) ? t('noteUneven') : '', bars && ['sem', 'ci'].includes(s.kind) && !(s.n > 1) ? t('noteN') : ''].filter(Boolean).join(' ');
  if (document.activeElement?.closest?.('#rows')) return; // a name is being typed
  $('rows').replaceChildren(...s.pts.slice(0, 2000).map((p, i) => {
    const v = vals[i], first = names ? el('input', { type: 'text', value: p.name ?? '', placeholder: String(i + 1), ariaLabel: `${t('nameHead')} ${i + 1}`, oninput: (e) => { p.name = e.target.value; } }) : show('x', v.x, v.ex);
    const row = el('tr', { onclick: () => { chosen = i; cursor = [p.x, p.y]; $('rows').querySelectorAll('tr').forEach((r, j) => r.setAttribute('aria-selected', j === i)); draw(); } },
      el('td', {}, first), el('td', { className: 'n' }, (v.check ? '? ' : '') + show(along, flat() ? v.x : v.y, v.err)), el('td', { className: 'n' }, showError(along, v.err)));
    if (bars) row.append(el('td', { className: 'n' }, v.half === null ? '' : show(along === 'x' && work.x.type === 'date' ? 'y' : along, v.half, v.err)));
    if (withSd) row.append(el('td', { className: 'n' }, sds[i] === null ? '' : num(Number(sds[i].toPrecision(3)), 12)));
    row.setAttribute('aria-selected', i === chosen);
    return row;
  }));
}
function render() { // called by kit.js at the start and after a change of language
  const busy = !!fig, choosing = !!sheet?.canvas && !fig;
  $('start').hidden = busy || choosing;
  $('desk').hidden = !busy && !choosing;
  $('panel').hidden = !busy;
  $('clear').disabled = !busy && !choosing;
  $('status').textContent = message ? t(...message) : '';
  document.querySelectorAll('[data-label]').forEach((e) => { e.ariaLabel = e.title = t(e.dataset.label); });
  document.querySelectorAll('[data-hint]').forEach((e) => { e.placeholder = t(e.dataset.hint); });
  canvas.ariaLabel = t('figure');
  $('pages').hidden = !choosing;
  $('again').hidden = !busy || !sheet?.canvas;
  $('undo').hidden = !busy;
  $('undo').disabled = !past.length;
  $('tools').hidden = !busy;
  if (choosing) {
    $('page').value = sheet.number; $('page').max = doc.pdf.numPages; $('pageOf').textContent = t('pageOf', { n: doc.pdf.numPages });
    $('prev').disabled = sheet.number < 2; $('next').disabled = sheet.number >= doc.pdf.numPages;
    $('how').textContent = t('how_cut');
  }
  if (busy) {
    buildMap();
    $('tools').replaceChildren(...TOOLS.map((k) => { const b = el('button', { type: 'button', onclick: () => { tool = k; render(); } }, t('tool_' + k)); b.setAttribute('aria-pressed', tool === k); return b; }));
    if (tool === 'points' || tool === 'bars') $('tools').append(el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: all, onchange: (e) => { all = e.target.checked; } }), t('all')));
    if (tool === 'errors') $('tools').append(el('button', { type: 'button', onclick: () => findErrors(false) }, t('findErrors')));
    $('how').textContent = t('how_' + tool, { slot: t('slot_' + slot) });
    buildAxes();
    $('tilt').checked = work.tilt;
    $('series').replaceChildren(...work.series.map((s, i) => { const b = el('button', { type: 'button', onclick: () => { work.active = i; chosen = -1; render(); } }, `${s.name} (${s.pts.length})`); b.setAttribute('aria-pressed', i === work.active); return b; }));
    if (work.series.length) $('series').append(el('button', { type: 'button', onclick: () => { keep(); newSeries({}); render(); } }, t('seriesAdd')));
    const s = series();
    if (s) {
      if (document.activeElement !== $('name')) $('name').value = s.name;
      $('n').value = s.n ?? '';
      $('kind').replaceChildren(...['unknown', 'sd', 'sem', 'ci'].map((k) => el('option', { value: k, selected: s.kind === k }, t('kind_' + k))));
      $('sample').replaceChildren(...['all', 'count', 'step'].map((k) => el('option', { value: k, selected: s.pick === k }, t('sample_' + k))));
      if (document.activeElement !== $('sampleN')) $('sampleN').value = s.amount ?? '';
    }
    for (const id of ['save', 'copy', 'account']) $(id).disabled = !map || !work.series.some((q) => q.pts.length);
    renderPanel();
  }
  draw();
}

// ---------- saving ----------
function table() {
  const head = ['series', 'name', 'x', 'ex', 'y', 'ey', 'lo', 'hi', 'kind', 'n', 'sd', 'how', 'check'].map((k) => t('col_' + k)), rows = [];
  const value = (axis, v, e) => (v === null ? null : work[axis].type === 'date' ? new Date(v).toISOString().slice(0, 10) : Axes.rounded(v, e)), error = (axis, e) => (e === null ? null : Number((work[axis].type === 'date' ? e / 864e5 : e).toPrecision(2)));
  const along = flat() ? 'x' : 'y';
  for (const s of work.series) for (const p of s.pts) {
    const v = valuesOf(p), bar = v.half !== null, sd = v.uneven ? null : Axes.sd(v.half, s.kind, s.n);
    rows.push([s.name, p.name ?? '', value('x', v.x, v.ex), error('x', v.ex), value('y', v.y, v.ey), error('y', v.ey), value(along, v.lo, v.err), value(along, v.hi, v.err), bar ? t('kind_' + s.kind) : '', bar ? s.n : null, sd === null ? null : Number(sd.toPrecision(4)), t('via_' + p.how), v.check ? t('yes') : '']);
  }
  const used = head.map((_, i) => i === 0 || i === 11 || rows.some((r) => r[i] !== null && r[i] !== ''));
  return [head, ...rows].map((r) => r.filter((_, i) => used[i]));
}
async function toClipboard(text) {
  try { await navigator.clipboard.writeText(text); say('copied'); } catch {
    const a = el('textarea', { value: text }); document.body.append(a); a.select();
    say(document.execCommand('copy') ? 'copied' : 'copyFail'); a.remove();
  }
}
function accountText() {
  const pts = work.series.flatMap((s) => s.pts), count = (how) => pts.filter((p) => p.how === how).length, vals = pts.map(valuesOf);
  const axes = ['x', 'y'].filter((k) => work[k].type !== 'names');
  return t('accountText', { source: $('source').value.trim() || t('accountSource'), v: TOOL.version, n: pts.length, pdf: count('pdf'), pixels: count('pixels'), hand: count('hand'),
    axes: axes.map((k) => t('accountAxis', { axis: k, a: valueText(work[k], work[k].va), b: valueText(work[k], work[k].vb), type: t('type_' + work[k].type) })).join('; '),
    error: axes.map((k) => `±${showError(k, vals.reduce((m, v) => Math.max(m, v['e' + k]), 0))} (${k})`).join(', '),
    sd: work.series.filter((s) => ['sem', 'ci'].includes(s.kind) && s.n > 1 && s.pts.some((p) => valuesOf(p).half !== null)).map((s) => t('accountSd', { name: s.name, kind: t('kind_' + s.kind), n: s.n })).join('') });
}

$('example').onclick = async () => { seal(); await openPdf(Uint8Array.from(atob(Example.pdf), (c) => c.charCodeAt(0)), Example.name); };
$('prev').onclick = () => showPage(sheet.number - 1);
$('next').onclick = () => showPage(sheet.number + 1);
$('page').onchange = () => showPage(Math.max(1, Math.min(doc.pdf.numPages, Math.round($('page').valueAsNumber) || 1)));
$('cut').onclick = () => cut([0, 0, sheet.view.width / 2, sheet.view.height / 2]);
$('again').onclick = () => { fig = work = null; render(); fit(); };
$('undo').onclick = undo;
$('in').onclick = () => zoom(1.4);
$('out').onclick = () => zoom(1 / 1.4);
$('fit').onclick = fit;
$('tilt').onchange = () => { keep(); work.tilt = $('tilt').checked; refresh(); render(); };
$('name').oninput = () => { series().name = $('name').value; render(); };
$('kind').onchange = () => { keep(); series().kind = $('kind').value; render(); };
$('n').oninput = () => { series().n = $('n').valueAsNumber || null; renderPanel(); };
$('sample').onchange = () => { keep(); const s = series(); s.pick = $('sample').value; s.amount = s.pick === 'step' ? '' : '50'; sample(s); render(); };
$('sampleN').oninput = () => { series().amount = $('sampleN').value; sample(series()); render(); };
$('drop').onclick = () => { keep(); work.series.splice(work.active, 1); work.active = Math.min(work.active, work.series.length - 1); chosen = -1; render(); };
$('save').onclick = () => { download(t('outFile'), Kit.toCsv(table(), lang)); say('saved'); };
$('copy').onclick = () => toClipboard(table().map((r) => r.map((v) => (typeof v === 'number' && lang === 'nl' ? String(v).replace('.', ',') : v ?? '')).join('\t')).join('\n'));
$('account').onclick = () => toClipboard(accountText());
$('project').onclick = () => { download(t('projectFile'), JSON.stringify({ tool: TOOL.id, version: TOOL.version, name: fig.name, source: $('source').value, work, vec: fig.vec, picture: fig.canvas.toDataURL('image/png') }), 'application/json'); say('saved'); };
onFiles(async ([file]) => open(file));
start();
