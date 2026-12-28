'use strict';
// Reads the lines, markers and bars that are drawn in a PDF. Their coordinates are in the file, so nothing has to be measured in pixels.
const Shapes = (() => {
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const at = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const near = (a, b, share) => Math.abs(a - b) <= share * Math.max(Math.abs(a), Math.abs(b)) + 0.15;

  // list: from pdf.js getOperatorList; view: from PDF points to picture pixels.
  // A shape: { nodes, closed, curved, stroke, fill, lw, x0, y0, x1, y1 }, one for every separate part of a path.
  function read(list, OPS, view) {
    const out = [], stack = [], forms = [];
    let s = { m: view, stroke: '#000000', fill: '#000000', lw: 1, seen: 1, seenFill: 1 };
    const strokes = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
    const fills = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
    const closes = new Set([OPS.closeStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
    const colour = (a) => (typeof a?.[0] === 'string' ? a[0] : 'pattern');
    list.fnArray.forEach((fn, i) => {
      const a = list.argsArray[i];
      if (fn === OPS.save) stack.push({ ...s });
      else if (fn === OPS.restore) s = stack.pop() ?? s;
      else if (fn === OPS.transform) s.m = mul(s.m, a);
      else if (fn === OPS.paintFormXObjectBegin) { forms.push(s); s = { ...s, m: a?.[0] ? mul(s.m, a[0]) : s.m }; }
      else if (fn === OPS.paintFormXObjectEnd) s = forms.pop() ?? s;
      else if (fn === OPS.setLineWidth) s.lw = a[0];
      else if (fn === OPS.setGState) for (const [k, v] of a[0] ?? []) { if (k === 'LW') s.lw = v; if (k === 'CA') s.seen = v; if (k === 'ca') s.seenFill = v; }
      else if (fn === OPS.setStrokeRGBColor) s.stroke = colour(a);
      else if (fn === OPS.setFillRGBColor) s.fill = colour(a);
      else if (fn === OPS.setStrokeColorN) s.stroke = 'pattern';
      else if (fn === OPS.setFillColorN) s.fill = 'pattern';
      else if (fn === OPS.constructPath) {
        const [op, [d]] = a, stroke = strokes.has(op) && s.seen > 0 ? s.stroke : null, fill = fills.has(op) && s.seenFill > 0 ? s.fill : null;
        if (!d || (!stroke && !fill)) return;
        const lw = s.lw * Math.sqrt(Math.abs(s.m[0] * s.m[3] - s.m[1] * s.m[2]));
        let nodes = [], curved = false, box = null;
        const see = (p) => { box ??= [p[0], p[1], p[0], p[1]]; box[0] = Math.min(box[0], p[0]); box[1] = Math.min(box[1], p[1]); box[2] = Math.max(box[2], p[0]); box[3] = Math.max(box[3], p[1]); };
        const add = (p) => { see(p); if (!nodes.length || dist(nodes.at(-1), p) > 1e-6) nodes.push(p); };
        const end = (closed) => {
          if (nodes.length > 1) {
            if (nodes.length > 2 && dist(nodes[0], nodes.at(-1)) < 0.02) { nodes.pop(); closed = true; }
            out.push({ nodes, closed: closed || closes.has(op) || !stroke, curved, stroke, fill, lw: stroke ? lw : 0, x0: box[0], y0: box[1], x1: box[2], y1: box[3] });
          }
          nodes = []; curved = false; box = null;
        };
        let start = null;
        for (let k = 0; k < d.length;) {
          const what = d[k++];
          if (what === 0) { end(false); start = at(s.m, d[k], d[k + 1]); add(start); k += 2; }
          else if (what === 1) { if (!nodes.length && start) add(start); add(at(s.m, d[k], d[k + 1])); k += 2; }
          else if (what === 2 || what === 3) { // curves: only as many steps as the picture can show
            if (!nodes.length && start) add(start);
            const n = what === 2 ? 3 : 2, from = nodes.at(-1), c = [];
            for (let j = 0; j < n; j++) c.push(at(s.m, d[k + 2 * j], d[k + 2 * j + 1]));
            k += 2 * n; curved = true;
            const steps = Math.max(2, Math.min(24, Math.ceil(dist(from, c.at(-1)) / 3)));
            for (let j = 1; j <= steps; j++) {
              const t = j / steps, r = 1 - t;
              add([0, 1].map((q) => (n === 3 ? r ** 3 * from[q] + 3 * r * r * t * c[0][q] + 3 * r * t * t * c[1][q] + t ** 3 * c[2][q] : r * r * from[q] + 2 * r * t * c[0][q] + t * t * c[1][q])));
            }
          } else end(true);
        }
        end(false);
      }
    });
    return out;
  }
  // Text with its middle, direction and size. Digits are about 0.7 of the letter size high.
  function text(items, view) {
    const out = [];
    for (const it of items) {
      if (!it.str?.trim()) continue;
      const m = mul(view, it.transform), size = Math.hypot(m[2], m[3]), scale = Math.hypot(view[0], view[1]);
      const dir = [m[0], m[1]].map((v) => v / (Math.hypot(m[0], m[1]) || 1)), up = [m[2], m[3]].map((v) => v / (size || 1)), w = it.width * scale;
      out.push({ str: it.str.trim(), at: [m[4], m[5]], end: [m[4] + dir[0] * w, m[5] + dir[1] * w], mid: [0, 1].map((q) => m[4 + q] + dir[q] * w / 2 + up[q] * 0.35 * size), dir, up, size, w });
    }
    return out;
  }
  // Keeps what is inside the chosen part of the page and moves it to that part's corner.
  function crop(shapes, words, [x, y, w, h]) {
    const move = (p) => [p[0] - x, p[1] - y];
    return {
      shapes: shapes.filter((s) => s.x1 >= x && s.x0 <= x + w && s.y1 >= y && s.y0 <= y + h).map((s) => ({ ...s, nodes: s.nodes.map(move), x0: s.x0 - x, x1: s.x1 - x, y0: s.y0 - y, y1: s.y1 - y })),
      words: words.map((t) => ({ ...t, at: move(t.at), end: move(t.end), mid: move(t.mid) })).filter((t) => t.mid[0] > 0 && t.mid[1] > 0 && t.mid[0] < w && t.mid[1] < h),
    };
  }

  // ---------- numbers along the axes ----------
  function numbers(words) {
    const used = new Set(), out = [];
    words.forEach((t, i) => {
      if (used.has(i)) return;
      let s = t.str.replace(/[−–]/g, '-').replace(/\s*%$/, ''), end = t.end, mid = t.mid, raised = '';
      if (/^(1|10|[\d.,]+\s*[×x·]\s*10)$/.test(s)) { // 10 with a small raised number behind it
        for (let j = i + 1; j < words.length && j < i + 4; j++) {
          const q = words[j], gap = dist(q.at, end), rise = (q.at[0] - t.at[0]) * t.up[0] + (q.at[1] - t.at[1]) * t.up[1];
          if (q.size > 0.9 * t.size || rise < 0.15 * t.size || rise > t.size || gap > 0.9 * t.size || !/^[-−–+\d]+$/.test(q.str)) break;
          raised += q.str.replace(/[−–]/g, '-'); end = q.end; used.add(j);
        }
      }
      let v;
      if (raised && s.endsWith('10')) {
        const m = s.match(/^([\d.,]+)\s*[×x·]/);
        v = Number(raised); v = Number.isFinite(v) ? (m ? Number(m[1].replace(',', '.')) : 1) * 10 ** v : null;
        const w = [end[0] - t.at[0], end[1] - t.at[1]], along = w[0] * t.dir[0] + w[1] * t.dir[1];
        mid = [0, 1].map((k) => t.at[k] + t.dir[k] * along / 2 + t.up[k] * 0.35 * t.size);
        end = [0, 1].map((k) => t.at[k] + t.dir[k] * along);
      } else v = Kit.number(s);
      if (v !== null) out.push({ v, alt: /^-?\d{1,3}([.,]\d{3})+$/.test(s) ? Number(s.replace(/[.,]/g, '')) : v, mid, from: t.at, end, size: t.size });
    });
    return out;
  }
  function line(pos, val) { // straight line pos = p + q * val, with the largest miss
    const n = pos.length, mv = val.reduce((a, b) => a + b, 0) / n, mp = pos.reduce((a, b) => a + b, 0) / n;
    let sv = 0, sc = 0;
    val.forEach((v, i) => { sv += (v - mv) ** 2; sc += (v - mv) * (pos[i] - mp); });
    if (!sv) return null;
    const q = sc / sv, p = mp - q * mv;
    return { p, q, miss: Math.max(...val.map((v, i) => Math.abs(p + q * v - pos[i]))) };
  }
  // Finds the numbers along one side. horizontal: the x axis. Returns an axis for Axes.make, or null.
  function axis(shapes, words, horizontal) {
    const k = horizontal ? 0 : 1, o = 1 - k, all = numbers(words), groups = [];
    // Numbers in one row or column: same middle, or same left or right edge.
    for (const key of horizontal ? ['mid'] : ['end', 'mid', 'from']) for (const t of all) {
      const g = all.filter((q) => Math.abs(q[key][o] - t[key][o]) < 0.2 * t.size && near(q.size, t.size, 0.1));
      if (g.length > 2) groups.push(g);
    }
    let best = null;
    for (const g0 of groups) {
      const tries = [g0, ...(g0.length > 3 ? g0.map((_, i) => g0.filter((__, j) => j !== i)) : [])];
      for (const g of tries) {
        const pos = g.map((t) => t.mid[k]), span = Math.max(...pos) - Math.min(...pos), size = g[0].size;
        if (span < 4 * size && span < 40) continue;
        for (const [type, vals] of [['linear', g.map((t) => t.v)], ['linear', g.map((t) => t.alt)], ['log', g.map((t) => t.v)], ['log', g.map((t) => t.alt)]]) {
          if (type === 'log' && vals.some((v) => v <= 0)) continue;
          const fit = line(pos, vals.map(Axes.forward[type]));
          if (!fit || fit.miss > Math.max(0.012 * span, 0.25 * size) || Math.abs(fit.q) * (Math.max(...vals) - Math.min(...vals)) === 0) continue;
          const score = g.length - fit.miss / span * 20 - (g[0].mid[o] > (best?.far ?? Infinity) && !horizontal ? 0.5 : 0) - (type === 'log' ? 0.05 : 0);
          if (!best || score > best.score) best = { score, g, vals, type, fit, size, far: g[0].mid[o] };
        }
      }
    }
    if (!best) return null;
    // The marks next to the numbers are more exact than the numbers themselves.
    const { g, vals, type, size } = best, marks = [];
    for (const s of shapes) if (s.stroke && s.nodes.length === 2 && Math.abs(s.nodes[0][k] - s.nodes[1][k]) < 0.05) marks.push({ at: s.nodes[0][k], lo: s[horizontal ? 'y0' : 'x0'], hi: s[horizontal ? 'y1' : 'x1'] });
    const found = g.map((t) => {
      const c = marks.filter((m) => Math.abs(m.at - t.mid[k]) < 0.6 * size).map((m) => ({ m, gap: Math.max(m.lo - t.mid[o], t.mid[o] - m.hi, 0) + Math.abs(m.at - t.mid[k]) + (m.hi - m.lo > 3 * size ? 3 * size : 0) })).filter((c) => c.gap < 9 * size).sort((a, b) => a.gap - b.gap)[0];
      return c?.m;
    });
    let pos = g.map((t) => t.mid[k]), e = Math.max(0.6, best.fit.miss), where = best.far;
    if (found.every(Boolean)) {
      const fit = line(found.map((m) => m.at), vals.map(Axes.forward[type]));
      if (fit.miss < 0.004 * Math.abs(fit.q * (Axes.forward[type](Math.max(...vals)) - Axes.forward[type](Math.min(...vals)))) + 0.1) {
        pos = found.map((m) => m.at); e = Math.max(0.1, fit.miss); best.fit = fit;
        const m = found[0]; where = Math.abs(m.lo - best.far) > Math.abs(m.hi - best.far) ? m.lo : m.hi;
      }
    }
    const order = vals.map((v, i) => i).sort((i, j) => vals[i] - vals[j]), ends = [order[0], order.at(-1)];
    const spot = (i) => { const p = best.fit.p + best.fit.q * Axes.forward[type](vals[i]); return horizontal ? [p, where] : [where, p]; };
    return { type, a: spot(ends[0]), b: spot(ends[1]), va: vals[ends[0]], vb: vals[ends[1]], e, count: g.length, marks: pos.length && e < 0.6 };
  }

  // ---------- picking ----------
  const mid = (s) => [(s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2];
  const style = (s) => `${s.stroke}|${s.fill}`;
  // The middle of a marker. Programs do not agree on the middle of a triangle (half the height or a third), so it gets a wider error.
  function centre(s, e) {
    const [x, y] = mid(s), h = s.y1 - s.y0, w = s.x1 - s.x0;
    if (s.nodes.length !== 3 || s.curved) return { x, y, e, h, w };
    const third = s.nodes.reduce((t, p) => t + p[1], 0) / 3;
    return { x, y: (y + third) / 2, e, ey: Math.max(e, Math.abs(y - third) / 2), h, w };
  }
  function points(shapes, words, p, size, e, one) {
    const small = shapes.filter((s) => Math.max(s.x1 - s.x0, s.y1 - s.y0) < 0.08 * size && Math.max(s.x1 - s.x0, s.y1 - s.y0) > 1);
    const far = (s) => dist(mid(s), p), hit = small.filter((s) => far(s) < Math.max(5, 0.8 * Math.max(s.x1 - s.x0, s.y1 - s.y0)))
      .sort((a, b) => (a.nodes.length < 3) - (b.nodes.length < 3) || far(a) - far(b))[0];
    // Some programs write a dot as a character.
    const dots = words.filter((t) => t.str === '●').map((t) => ({ x: t.at[0] + t.dir[0] * 0.396 * t.size + t.up[0] * 0.347 * t.size, y: t.at[1] + t.dir[1] * 0.396 * t.size + t.up[1] * 0.347 * t.size, e: 3 * e, h: 0.72 * t.size, w: 0.72 * t.size }));
    const dot = dots.find((d) => dist([d.x, d.y], p) < d.w);
    if (!hit) return dot ? { points: one ? [dot] : dots.filter((d) => near(d.w, dot.w, 0.05)), colour: null } : null;
    const same = one ? [hit] : small.filter((s) => style(s) === style(hit) && s.nodes.length === hit.nodes.length && s.closed === hit.closed && near(s.x1 - s.x0, hit.x1 - hit.x0, 0.05) && near(s.y1 - s.y0, hit.y1 - hit.y0, 0.05));
    const out = [];
    for (const c of same.map((s) => centre(s, e))) if (!out.some((q) => Math.abs(q.x - c.x) < 0.05 && Math.abs(q.y - c.y) < 0.05)) out.push(c);
    return { points: out.sort((a, b) => a.x - b.x), colour: hit.fill && hit.fill !== '#ffffff' ? hit.fill : hit.stroke };
  }
  const toSegment = (p, a, b) => {
    const d = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1)));
    return Math.hypot(a[0] + t * d[0] - p[0], a[1] + t * d[1] - p[1]);
  };
  const segments = (s) => s.nodes.map((n, i) => [n, s.nodes[i + 1] ?? (s.closed ? s.nodes[0] : null)]).filter((q) => q[1]);
  function curve(shapes, p, size, tol) {
    const c = shapes.filter((s) => s.stroke && !s.closed && p[0] > s.x0 - tol && p[0] < s.x1 + tol && p[1] > s.y0 - tol && p[1] < s.y1 + tol)
      .map((s) => ({ s, d: Math.min(...segments(s).map(([a, b]) => toSegment(p, a, b))), plain: s.nodes.length === 2 && (s.x1 - s.x0 < 0.05 || s.y1 - s.y0 < 0.05) }))
      .filter((c) => c.d < tol).sort((a, b) => a.plain - b.plain || a.d - b.d)[0];
    if (!c || c.plain) return null;
    // A line can be written as many loose pieces; put pieces with the same look end to end.
    let nodes = [...c.s.nodes];
    const rest = new Set(shapes.filter((s) => s !== c.s && s.stroke === c.s.stroke && !s.closed && near(s.lw, c.s.lw, 0.02)));
    for (let more = true; more;) {
      more = false;
      for (const s of rest) {
        const [a, b] = [s.nodes[0], s.nodes.at(-1)], [first, last] = [nodes[0], nodes.at(-1)];
        const joined = dist(a, last) < 0.1 ? [...nodes, ...s.nodes.slice(1)] : dist(b, last) < 0.1 ? [...nodes, ...s.nodes.toReversed().slice(1)] : dist(b, first) < 0.1 ? [...s.nodes, ...nodes.slice(1)] : dist(a, first) < 0.1 ? [...s.nodes.toReversed(), ...nodes.slice(1)] : null;
        if (joined) { nodes = joined; rest.delete(s); more = true; }
      }
    }
    if (nodes[0][0] > nodes.at(-1)[0]) nodes.reverse();
    return { nodes, colour: c.s.stroke, curved: c.s.curved };
  }
  const isBox = (s) => s.fill !== null || s.stroke !== null ? s.nodes.length === 4 && s.closed && s.nodes.every((n) => (Math.abs(n[0] - s.x0) < 0.05 || Math.abs(n[0] - s.x1) < 0.05) && (Math.abs(n[1] - s.y0) < 0.05 || Math.abs(n[1] - s.y1) < 0.05)) : false;
  // Returns boxes [x0, y0, x1, y1]; which end is the value is decided later.
  function bars(shapes, p, upright, size, one) {
    const boxes = shapes.filter(isBox), area = (s) => (s.x1 - s.x0) * (s.y1 - s.y0);
    const hit = boxes.filter((s) => p[0] > s.x0 && p[0] < s.x1 && p[1] > s.y0 && p[1] < s.y1).sort((a, b) => area(a) - area(b))[0];
    if (!hit || (upright ? hit.x1 - hit.x0 : hit.y1 - hit.y0) > 0.6 * size) return null;
    const wide = (s) => (upright ? s.x1 - s.x0 : s.y1 - s.y0), out = [];
    for (const s of one ? [hit] : boxes.filter((s) => (s.fill ?? s.stroke) === (hit.fill ?? hit.stroke) && near(wide(s), wide(hit), 0.02))) {
      if (!out.some((b) => Math.abs(b[0] - s.x0) < 0.1 && Math.abs(b[1] - s.y0) < 0.1 && Math.abs(b[2] - s.x1) < 0.1)) out.push([s.x0, s.y0, s.x1, s.y1]);
    }
    return { boxes: out, colour: hit.fill ?? hit.stroke };
  }
  // Ends of the error bar through a point. upright: a vertical bar. limit: longer lines are grid lines.
  function whisker(shapes, q, upright, colour, limit) {
    const k = upright ? 1 : 0, o = 1 - k, c = [q.x, q.y], half = (upright ? q.h : q.w) / 2 || 0, found = [];
    for (const s of shapes) {
      if (!s.stroke || (upright ? s.x0 > c[0] + 1 || s.x1 < c[0] - 1 : s.y0 > c[1] + 1 || s.y1 < c[1] - 1)) continue;
      for (const [a, b] of segments(s)) {
        if (Math.abs(a[o] - b[o]) > 0.1 || Math.abs(a[o] - c[o]) > 1) continue;
        const lo = Math.min(a[k], b[k]), hi = Math.max(a[k], b[k]);
        if (hi - lo > limit || hi - lo < 0.3 || lo > c[k] + half + 1 || hi < c[k] - half - 1) continue;
        found.push({ lo, hi, other: s.stroke !== colour });
      }
    }
    const through = found.filter((f) => f.lo < c[k] - 0.2 && f.hi > c[k] + 0.2).sort((a, b) => a.other - b.other || Math.abs(a.lo + a.hi - 2 * c[k]) - Math.abs(b.lo + b.hi - 2 * c[k]))[0];
    if (through) return [through.lo, through.hi];
    const lo = found.filter((f) => f.lo < c[k] - half && f.hi <= c[k] + half + 1).sort((a, b) => a.other - b.other || a.lo - b.lo)[0], hi = found.filter((f) => f.hi > c[k] + half && f.lo >= c[k] - half - 1).sort((a, b) => a.other - b.other || b.hi - a.hi)[0];
    if (half && !(lo && hi) && (lo ?? hi)?.other) return null; // one loose end in another colour belongs to a neighbour
    return lo || hi ? [lo?.lo ?? null, hi?.hi ?? null] : null;
  }
  return { read, text, crop, numbers, axis, points, curve, bars, whisker };
})();
globalThis.Shapes = Shapes;
