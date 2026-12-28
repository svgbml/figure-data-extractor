'use strict';
// Reads markers, curves, bars and error bars from the pixels of a picture. img: { width, height, data } with RGBA bytes.
const Pixels = (() => {
  const rgb = (img, x, y) => { const i = 4 * (y * img.width + x); return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
  const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const median = (v) => { const s = [...v].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };

  function background(img) { // the most common colour
    const count = new Map(), step = Math.max(1, Math.floor(img.width * img.height / 200000));
    for (let i = 0; i < img.width * img.height; i += step) { const k = (img.data[4 * i] >> 3) << 10 | (img.data[4 * i + 1] >> 3) << 5 | img.data[4 * i + 2] >> 3; const c = count.get(k) ?? [0, 0, 0, 0]; c[0]++; for (let j = 0; j < 3; j++) c[j + 1] += img.data[4 * i + j]; count.set(k, c); }
    const c = [...count.values()].sort((a, b) => b[0] - a[0])[0];
    return c.slice(1).map((v) => v / c[0]);
  }
  // The drawn pixel closest to p, and the strongest colour right next to it (the edge of a line is a mix with the background).
  function pick(img, p, bg, reach = 8) {
    let best = null;
    const [px, py] = p.map(Math.floor);
    for (let y = Math.max(0, py - reach); y <= Math.min(img.height - 1, py + reach); y++) for (let x = Math.max(0, px - reach); x <= Math.min(img.width - 1, px + reach); x++) {
      const d = Math.hypot(x + 0.5 - p[0], y + 0.5 - p[1]);
      if (d <= reach && apart(rgb(img, x, y), bg) > 25 && (!best || d < best.d)) best = { x, y, d };
    }
    if (!best) return null;
    let top = rgb(img, best.x, best.y), { x: bx, y: by } = best;
    for (let y = Math.max(0, best.y - 1); y <= Math.min(img.height - 1, best.y + 1); y++) for (let x = Math.max(0, best.x - 1); x <= Math.min(img.width - 1, best.x + 1); x++) {
      const c = rgb(img, x, y);
      if (apart(c, bg) > apart(top, bg) + 8) { top = c; bx = x; by = y; }
    }
    return { x: bx, y: by, colour: top };
  }
  // 1 where the colour fits. margin: share of the distance between the colour and the background.
  function mask(img, colour, bg, margin) {
    const out = new Uint8Array(img.width * img.height), limit = Math.max(18, margin * apart(colour, bg));
    for (let i = 0; i < out.length; i++) out[i] = Math.hypot(img.data[4 * i] - colour[0], img.data[4 * i + 1] - colour[1], img.data[4 * i + 2] - colour[2]) <= limit ? 1 : 0;
    return out;
  }
  function parts(m, w, h) { // connected groups of pixels
    const label = new Int32Array(m.length), out = [], queue = [];
    for (let i = 0; i < m.length; i++) {
      if (!m[i] || label[i]) continue;
      const c = { id: out.length + 1, cells: [], x0: w, y0: h, x1: 0, y1: 0 };
      queue.push(i); label[i] = c.id;
      while (queue.length) {
        const q = queue.pop(), x = q % w, y = (q - x) / w;
        c.cells.push(q);
        c.x0 = Math.min(c.x0, x); c.x1 = Math.max(c.x1, x + 1); c.y0 = Math.min(c.y0, y); c.y1 = Math.max(c.y1, y + 1);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy, n = ny * w + nx;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && m[n] && !label[n]) { label[n] = c.id; queue.push(n); }
        }
      }
      out.push(c);
    }
    return { label, list: out };
  }
  function erode(m, w, h) {
    const out = new Uint8Array(m.length);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; out[i] = m[i] & m[i - 1] & m[i + 1] & m[i - w] & m[i + w]; }
    return out;
  }
  function fillHoles(m, w, h, largest) { // so that open markers count as closed ones
    const inverse = m.map((v) => 1 - v), out = m.slice();
    // Holes are connected through sides only, but a diagonal leak is rare enough in drawn outlines.
    for (const c of parts(inverse, w, h).list) if (c.x1 - c.x0 < largest && c.y1 - c.y0 < largest) for (const i of c.cells) out[i] = 1;
    return out;
  }
  // Markers with the look of the one at p. Returns { points: [{ x, y, w, h, e, unsure }], colour } or null.
  function points(img, p, { margin = 0.4, one = false } = {}) {
    const { width: w, height: h } = img, bg = background(img), hit = pick(img, p, bg);
    if (!hit) return null;
    const plain = mask(img, hit.colour, bg, margin), largest = Math.max(12, 0.07 * Math.max(w, h));
    const search = (start) => {
      let m = start;
      for (let r = 0; r < 12; r++) {
        const { label, list } = parts(m, w, h);
        let c = null, best = Infinity; // the group closest to p
        for (let y = Math.max(0, Math.floor(p[1] - 10)); y < Math.min(h, p[1] + 10); y++) for (let x = Math.max(0, Math.floor(p[0] - 10)); x < Math.min(w, p[0] + 10); x++) {
          const l = label[y * w + x], d = Math.hypot(x + 0.5 - p[0], y + 0.5 - p[1]);
          if (l && d < best) { best = d; c = list[l - 1]; }
        }
        if (!c) return null;
        const cw = c.x1 - c.x0, ch = c.y1 - c.y0;
        if (Math.max(cw, ch) <= largest && cw / ch < 1.6 && ch / cw < 1.6 && c.cells.length / (cw * ch) > 0.45) {
          let deep = 0, inner = m; // how far the marker can still shrink
          while (deep < 40) { inner = erode(inner, w, h); if (!c.cells.some((i) => inner[i])) break; deep++; }
          return { m, r, c, list, deep };
        }
        m = erode(m, w, h);
      }
      return null;
    };
    const closed = fillHoles(plain, w, h, largest), solid = search(plain), filled = search(closed);
    const useFilled = filled && (!solid || filled.r + filled.deep > solid.r + solid.deep + 1), base = useFilled ? closed : plain;
    let s = useFilled ? filled : solid;
    if (!s) return null;
    const joined = s.r > 0;
    // Markers of which the middle of mass is not the middle: triangles. Programs disagree on which one is the data point, so take the place in between.
    let shift = [0, 0], doubt = [0, 0];
    // Two overlapping markers were clicked if there are several smaller ones that look the same.
    const usual = () => {
      const count = (c) => s.list.filter((q) => Math.abs((q.x1 - q.x0) - (c.x1 - c.x0)) < 2 && Math.abs((q.y1 - q.y0) - (c.y1 - c.y0)) < 2 && Math.abs(q.cells.length - c.cells.length) < 3 + 0.06 * c.cells.length).length;
      if (count(s.c) > 2) return;
      const small = s.list.filter((q) => q.cells.length > 0.35 * s.c.cells.length && q.cells.length < 0.95 * s.c.cells.length && q.cells.length > 8 && q.cells.length > 0.45 * (q.x1 - q.x0) * (q.y1 - q.y0) && (q.x1 - q.x0) < 1.5 * (q.y1 - q.y0) && (q.y1 - q.y0) < 1.5 * (q.x1 - q.x0)).map((c) => [count(c), c]).filter((v) => v[0] > 2).sort((a, b) => b[0] * b[1].cells.length - a[0] * a[1].cells.length)[0];
      if (small && small[0] > count(s.c)) s.c = small[1];
    };
    usual();
    // Shave off thin lines through the markers (error bars, a connecting line), as long as enough of the marker is left.
    const shave = Math.floor((s.r + s.deep) / 2) - s.r;
    if (shave > 0) {
      let m = s.m;
      for (let i = 0; i < shave; i++) m = erode(m, w, h);
      const { list } = parts(m, w, h), c = list.filter((q) => q.x0 >= s.c.x0 && q.x1 <= s.c.x1 && q.y0 >= s.c.y0 && q.y1 <= s.c.y1).sort((a, b) => b.cells.length - a.cells.length)[0];
      if (c) s = { m, r: s.r + shave, c, list, deep: s.deep - shave };
    }
    if (s.r) usual();
    {
      const { c, r } = s, whole = new Set(c.cells);
      for (let i = 0, edge = c.cells; i < r; i++) { const next = []; for (const q of edge) for (const k of [q - 1, q + 1, q - w, q + w]) if (k >= 0 && k < base.length && base[k] && !whole.has(k)) { whole.add(k); next.push(k); } edge = next; }
      const xs = [...whole].map((i) => i % w), ys = [...whole].map((i) => Math.floor(i / w)), mean = (v) => v.reduce((a, b) => a + b, 0) / v.length, span = (v) => v.reduce(([a, b], k) => [Math.min(a, k), Math.max(b, k)], [Infinity, -Infinity]);
      const own = [mean(c.cells.map((i) => i % w)), mean(c.cells.map((i) => Math.floor(i / w)))];
      [xs, ys].forEach((v, k) => { const [a, b] = span(v), gap = (a + b) / 2 - mean(v); if (Math.abs(gap) > 0.055 * (b - a + 1)) { shift[k] = mean(v) + gap / 2 - own[k]; doubt[k] = Math.abs(gap) / 2 + 0.8; } });
    }
    const { c: ref, r, list, m } = s, cw = ref.x1 - ref.x0, ch = ref.y1 - ref.y0, n = ref.cells.length, out = [];
    const middle = (c) => { let x = 0, y = 0; for (const i of c.cells) { x += i % w; y += Math.floor(i / w); } return [x / c.cells.length + 0.5, y / c.cells.length + 0.5]; };
    const add = (x, y, unsure) => { const e = unsure ? 1.5 : joined ? 1.3 : 1; out.push({ x: x + shift[0], y: y + shift[1], w: cw + 2 * r, h: ch + 2 * r, e: e + doubt[0], ey: e + doubt[1], unsure }); };
    const template = ref.cells.map((i) => [i % w - ref.x0, Math.floor(i / w) - ref.y0]), slack = Math.max(1.5, 0.3 * Math.max(cw, ch));
    for (const c of one ? [ref] : list) {
      const kw = c.x1 - c.x0, kh = c.y1 - c.y0;
      if (Math.abs(kw - cw) <= slack && Math.abs(kh - ch) <= slack) { if (c.cells.length > 0.6 * n && c.cells.length < 1.5 * n) add(...middle(c), false); continue; }
      if (c.cells.length < 1.1 * n || c.cells.length > 40 * n || kw < cw - 1 || kh < ch - 1 || !template.length) continue;
      // Markers on top of each other: put copies of the marker where they fit and cover the most that is left.
      const left = new Set(c.cells), spots = [];
      for (let y = c.y0; y <= c.y1 - ch; y++) for (let x = c.x0; x <= c.x1 - cw; x++) {
        const cells = template.map(([dx, dy]) => (y + dy) * w + x + dx);
        if (cells.reduce((t, i) => t + m[i], 0) >= 0.93 * n) spots.push({ x, y, cells });
      }
      const covered = spots.reduce((t, q) => { q.cells.forEach((i) => t.add(i)); return t; }, new Set());
      if (covered.size < 0.6 * c.cells.length) continue; // letters and lines are not markers
      while (left.size > 0.15 * n) {
        let best = null, gain = Math.max(2, 0.15 * n);
        for (const q of spots) { let g = 0; for (const i of q.cells) if (left.has(i)) g++; if (g > gain) { gain = g; best = q; } }
        if (!best) break;
        best.cells.forEach((i) => left.delete(i));
        const [mx, my] = middle(ref);
        add(best.x + mx - ref.x0, best.y + my - ref.y0, true);
      }
    }
    return out.length ? { points: out.sort((a, b) => a.x - b.x), colour: hit.colour } : null;
  }
  // Follows a line from p to both sides, one place per column. Returns { nodes: [[x, y]], colour, lw } or null.
  function curve(img, p, { margin = 0.4 } = {}) {
    const { width: w, height: h } = img, bg = background(img), hit = pick(img, p, bg);
    if (!hit) return null;
    const total = apart(hit.colour, bg) || 1, m = mask(img, hit.colour, bg, Math.max(margin, 0.3)), gap = Math.max(6, Math.round(0.025 * w));
    const runs = (x) => {
      const out = [];
      for (let y = 0; y < h; y++) {
        if (!m[y * w + x]) continue;
        const r = { top: y, bottom: y };
        while (r.bottom + 1 < h && m[(r.bottom + 1) * w + x]) r.bottom++;
        let s = 0, t = 0; // the half covered pixels at the edges count for their share
        for (let q = Math.max(0, r.top - 1); q <= Math.min(h - 1, r.bottom + 1); q++) { const share = Math.max(0, Math.min(1, 1 - apart(rgb(img, x, q), hit.colour) / total)); s += share; t += share * (q + 0.5); }
        r.y = t / s; r.size = s;
        out.push(r); y = r.bottom;
      }
      return out;
    };
    const first = runs(hit.x).filter((r) => hit.y >= r.top - 1 && hit.y <= r.bottom + 1)[0];
    if (!first) return null;
    const follow = (dir) => {
      const out = [];
      let last = first, lastX = hit.x, slope = 0;
      for (let x = hit.x + dir; x >= 0 && x < w; x += dir) {
        const step = Math.abs(x - lastX);
        if (step > gap) break;
        const guess = last.y + slope * step, all = runs(x);
        const touching = step === 1 ? all.filter((r) => r.top <= last.bottom + 2 && r.bottom >= last.top - 2) : [];
        const reach = 4 + (Math.abs(slope) * 0.6 + 0.5) * step;
        const r = (touching.length ? touching : all.filter((c) => Math.abs(c.y - guess) < reach)).sort((a, b) => Math.abs(a.y - guess) - Math.abs(b.y - guess))[0];
        if (!r) continue;
        out.push({ x, ...r });
        const back = out.at(-6) ?? { x: hit.x, y: first.y };
        if (x !== back.x) slope = (r.y - back.y) / Math.abs(x - back.x);
        last = r; lastX = x;
      }
      return out;
    };
    const line = [...follow(-1).reverse(), { x: hit.x, ...first }, ...follow(1)], lw = median(line.map((r) => r.size));
    if (line.length < 5) return null;
    // At a top or a dip the column holds more than the tip; take the outer edge there.
    const nodes = line.map((r, i) => {
      const a = line[i - 1], b = line[i + 1];
      if (a && b && r.size > 1.5 * lw) {
        if (r.top < a.top && r.top <= b.top || r.top <= a.top && r.top < b.top) return [r.x + 0.5, r.top + lw / 2];
        if (r.bottom > a.bottom && r.bottom >= b.bottom || r.bottom >= a.bottom && r.bottom > b.bottom) return [r.x + 0.5, r.bottom + 1 - lw / 2];
      }
      return [r.x + 0.5, r.y];
    });
    return { nodes, colour: hit.colour, lw };
  }
  // Bars with the colour at p, as boxes [x0, y0, x1, y1]. upright: the bars stand up.
  function bars(img, p, upright, { margin = 0.4, one = false } = {}) {
    const { width: w, height: h } = img, bg = background(img), px = Math.floor(p[0]), py = Math.floor(p[1]);
    if (px < 1 || py < 1 || px >= w - 1 || py >= h - 1) return null;
    const colour = rgb(img, px, py), own = apart(colour, bg);
    const m = mask(img, colour, bg, own > 12 ? Math.min(margin, 0.45) : 0);
    if (own <= 12) for (let i = 0; i < m.length; i++) m[i] = apart([img.data[4 * i], img.data[4 * i + 1], img.data[4 * i + 2]], colour) < 14 ? 1 : 0; // a white bar with an outline
    const { label, list } = parts(m, w, h), id = label[py * w + px];
    if (!id) return null;
    const hit = list[id - 1], wide = (c) => (upright ? c.x1 - c.x0 : c.y1 - c.y0), long = (c) => (upright ? c.y1 - c.y0 : c.x1 - c.x0);
    if (wide(hit) < 4 || wide(hit) > 0.6 * (upright ? w : h)) return null;
    const look = (along, across) => (upright ? rgb(img, across, along) : rgb(img, along, across));
    const box = (c) => {
      const from = upright ? c.x0 : c.y0, to = upright ? c.x1 : c.y1, size = upright ? h : w;
      const inColumn = (a) => { let lo = -1, hi = -1; for (let i = upright ? c.y0 : c.x0; i < (upright ? c.y1 : c.x1); i++) if (label[upright ? i * w + a : a * w + i] === c.id) { if (lo < 0) lo = i; hi = i + 1; } return [lo, hi]; };
      const edge = (i, a, dir) => { // i: the last pixel of the fill; continue outward over the outline
        let sum = 0, place = 0, partly = 0, outline = false;
        for (let k = 1; k <= Math.max(6, 0.02 * size); k++) {
          const q = i + dir * k;
          if (q < 0 || q >= size) break;
          const c0 = look(q, a), d = apart(c0, bg);
          if (d < 0.08 * Math.max(own, 60)) break;
          if (apart(c0, colour) > 0.25 * Math.max(own, 60) && d > 1.15 * own) outline = true;
          sum += d; place += d * (q + 0.5); partly += Math.min(1, d / (own || 1));
        }
        const border = dir > 0 ? i + 1 : i;
        return outline ? place / sum : border + dir * Math.min(partly, 1);
      };
      const columns = [], ends = [[], []];
      for (let a = Math.floor(from + 0.2 * (to - from)); a < Math.ceil(to - 0.2 * (to - from)); a++) columns.push(a);
      for (const a of columns) { const [lo, hi] = inColumn(a); if (lo >= 0) { ends[0].push(edge(lo, a, -1)); ends[1].push(edge(hi - 1, a, 1)); } }
      if (!ends[0].length) return null;
      const [lo, hi] = ends.map(median);
      return upright ? [c.x0, lo, c.x1, hi] : [lo, c.y0, hi, c.y1];
    };
    const same = one ? [hit] : list.filter((c) => Math.abs(wide(c) - wide(hit)) <= Math.max(2, 0.06 * wide(hit)) && long(c) > 1 && c.cells.length > 0.6 * wide(c) * long(c));
    const out = same.map(box).filter(Boolean);
    return out.length ? { boxes: out.sort((a, b) => (upright ? a[0] - b[0] : a[1] - b[1])), colour } : null;
  }
  // Follows an error bar outward from a point. dir: -1 (up or left) or 1. Returns the place of its end, or null.
  // ground: the colour around the error bar if that is not the background, so inside a bar.
  function whisker(img, q, upright, dir, limit, ground = null) {
    const { width: w, height: h } = img, bg = ground ?? background(img), size = upright ? h : w, side = upright ? w : h;
    const c = upright ? [q.y, q.x] : [q.x, q.y], half = (upright ? q.h : q.w) / 2 || 0;
    const look = (along, across) => (upright ? rgb(img, across, along) : rgb(img, along, across));
    const start = Math.floor(c[0] + dir * (half + 2));
    let best = null;
    for (let a = Math.max(0, Math.floor(c[1]) - 2); a <= Math.min(side - 1, Math.floor(c[1]) + 2); a++) {
      if (start < 0 || start >= size) continue;
      const colour = look(start, a), own = apart(colour, bg);
      if (own < 60) continue;
      // A mix of this line and the background is the soft edge of the line. Another colour is something else drawn on top.
      const strange = (c) => { const t = Math.max(0, Math.min(1.2, colour.reduce((s, v, j) => s + (c[j] - bg[j]) * (v - bg[j]), 0) / own ** 2)); return apart(c, bg.map((v, j) => v + t * (colour[j] - v))) > 0.35 * own; };
      let i = start, blocked = false;
      while (i + dir >= 0 && i + dir < size && apart(look(i + dir, a), bg) > 0.5 * own) { i += dir; if (strange(look(i, a))) { blocked = true; break; } }
      if (blocked) continue;
      const length = Math.abs(i - start) + 1;
      if (!best || own * length > best.own * best.length) best = { a, i, own, length };
    }
    if (!best || best.length > limit || best.length < 2) return null;
    // The end itself: part of a pixel, and half the thickness of the cap back.
    const { a, i, own } = best, next = i + dir, share = next >= 0 && next < size ? Math.min(1, apart(look(next, a), bg) / own) : 0;
    let end = (dir > 0 ? i + 1 : i) + dir * share, cap = 0;
    const width = (row) => { let n = 1; for (const d of [-1, 1]) for (let k = a + d; k >= 0 && k < side && apart(look(row, k), bg) > 0.35 * own; k += d) n++; return n; };
    const shaft = median([0, 1, 2].map((k) => width(Math.max(0, Math.min(size - 1, start + dir * Math.min(k, best.length - 1))))));
    for (let k = 0; k < 8 && width(i - dir * k) >= Math.max(shaft + 3, 4); k++) cap++;
    if (cap && cap < 8) { // middle of the cap, from a column next to the shaft
      let s = 0, t = 0;
      for (const b of [a - Math.ceil(shaft / 2) - 1, a + Math.ceil(shaft / 2) + 1]) if (b >= 0 && b < side) for (let k = i - dir * (cap + 1); k !== i + 3 * dir; k += dir) if (k >= 0 && k < size) { const d = apart(look(k, b), bg); s += d; t += d * (k + 0.5); }
      if (s) end = t / s;
    }
    return end;
  }
  return { background, pick, points, curve, bars, whisker, apart };
})();
globalThis.Pixels = Pixels;
