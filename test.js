// node --test    (only invented data)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const TOOL = require('./tool.js');
globalThis.TOOL = TOOL;
for (const f of ['kit-text', 'kit', 'axes', 'shapes', 'pixels', 'example', 'text']) require(`./${f}.js`);
const read = (f) => fs.readFileSync(`${__dirname}/${f}`, 'utf8');

const { png, pdf } = require('./check.js');
const truth = JSON.parse(read('test-files/truth.json'));
const close = (a, b, d, why) => assert.ok(Math.abs(a - b) <= d, `${why ?? ''} ${a} is not ${b} (within ${d})`);
const axesOf = (name, dpi, type = 'linear') => { // the real place of the axes in a PNG
  const { o, e, xlim, ylim } = truth[name].axes[dpi];
  return Axes.make(type === 'names' ? { type } : { type, a: o, b: [e[0], o[1]], va: xlim[0], vb: xlim[1], e: 0.5 }, { type: 'linear', a: o, b: [o[0], e[1]], va: ylim[0], vb: ylim[1], e: 0.5 });
};
const closest = (list, p) => list.map((q) => [Math.hypot(q.x - p[0], q.y - p[1]), q]).sort((a, b) => a[0] - b[0])[0];

test('axes: ordinary, logarithmic, date and turned', () => {
  const y = { type: 'linear', a: [0, 100], b: [0, 0], va: 0, vb: 50, e: 0 };
  const log = Axes.make({ type: 'log', a: [0, 100], b: [200, 100], va: 1, vb: 100, e: 0 }, y);
  close(log.X.value([100, 40]), 10, 1e-9); close(log.Y.value([100, 40]), 30, 1e-9); close(log.Y.error([100, 40], 1), 0.5, 1e-9);
  const date = Axes.make({ type: 'date', a: [0, 0], b: [100, 0], va: Date.UTC(2020, 0, 1), vb: Date.UTC(2020, 0, 11), e: 0 }, y);
  assert.equal(new Date(date.X.value([50, 0])).toISOString().slice(0, 10), '2020-01-06');
  const turn = ([a, b]) => { const c = Math.cos(0.1), s = Math.sin(0.1); return [c * a - s * b, s * a + c * b]; };
  const turned = Axes.make({ type: 'linear', a: turn([0, 100]), b: turn([200, 100]), va: 0, vb: 10, e: 0 }, { ...y, a: turn([0, 100]), b: turn([0, 0]) });
  close(turned.X.value(turn([50, 20])), 2.5, 1e-9); close(turned.Y.value(turn([50, 20])), 40, 1e-9);
  assert.equal(Axes.problem({ type: 'log', a: [0, 0], b: [9, 0], va: 0, vb: 1 }), 'log');
  assert.equal(Axes.make({ type: 'names' }, { type: 'names' }), null);
  assert.equal(Axes.rounded(12.3456, 0.03), 12.346);
});
test('error bars to SD', () => { // t values from the usual table
  close(Axes.t975(1), 12.706, 0.001); close(Axes.t975(9), 2.262, 0.001); close(Axes.t975(100), 1.984, 0.001);
  assert.equal(Axes.sd(2, 'sd', null), 2); assert.equal(Axes.sd(2, 'sem', 9), 6); close(Axes.sd(2.262, 'ci', 10), Math.sqrt(10), 0.001);
  assert.equal(Axes.sd(2, 'sem', null), null); assert.equal(Axes.sd(2, 'unknown', 9), null);
});
test('PDF: points and error bars on a logarithmic axis', async () => {
  const d = await pdf('dose.pdf'), T = truth.dose, x = Shapes.axis(d.shapes, d.words, true), y = Shapes.axis(d.shapes, d.words, false), map = Axes.make(x, y);
  assert.equal(x.type, 'log'); assert.equal(y.type, 'linear');
  for (const [k, e] of [['a', 'ea'], ['b', 'eb']]) {
    const r = Shapes.points(d.shapes, d.words, map.place(T.x[4], T[k][4]), d.width, d.e);
    assert.equal(r.points.length, 12); // and the one in the legend
    T.x.forEach((v, i) => {
      const [, q] = closest(r.points, map.place(v, T[k][i])), [lo, hi] = Shapes.whisker(d.shapes, q, true, r.colour, d.height);
      close(map.X.value([q.x, q.y]) / v, 1, 1e-4); close(map.Y.value([q.x, q.y]), T[k][i], 0.01);
      close(map.Y.value([q.x, lo]), T[k][i] + T[e][i], 0.01); close(map.Y.value([q.x, hi]), T[k][i] - T[e][i], 0.01);
    });
  }
});
test('PDF: bars, lines and overlapping points', async () => {
  let d = await pdf('bars.pdf'), map = Axes.make({ type: 'names' }, Shapes.axis(d.shapes, d.words, false));
  assert.equal(Shapes.axis(d.shapes, d.words, true), null);
  const { boxes } = Shapes.bars(d.shapes, [0.45 * d.width, 0.8 * d.height], true, d.width);
  boxes.forEach(([x0, y0, x1], i) => {
    const q = { x: (x0 + x1) / 2, y: y0, w: 0, h: 0 }, [lo, hi] = Shapes.whisker(d.shapes, q, true, null, d.height), T = truth.bars;
    close(map.Y.value([q.x, y0]), T.v[i], 0.01); close(map.Y.value([q.x, lo]), T.v[i] + T.e[i], 0.01); close(map.Y.value([q.x, hi]), T.v[i] - T.e[i], 0.01);
  });
  d = await pdf('curves.pdf'); map = Axes.make(Shapes.axis(d.shapes, d.words, true), Shapes.axis(d.shapes, d.words, false));
  for (const k of ['p', 'q']) { const T = truth.curves, c = Shapes.curve(d.shapes, map.place(T.t[40], T[k][40]), d.width, 6); assert.equal(c.nodes.length, 181); c.nodes.forEach((n, i) => close(map.Y.value(n), T[k][i], 0.001)); }
  d = await pdf('scatter.pdf'); map = Axes.make(Shapes.axis(d.shapes, d.words, true), Shapes.axis(d.shapes, d.words, false));
  assert.equal(Shapes.points(d.shapes, d.words, map.place(truth.scatter.x[0], truth.scatter.y[0]), d.width, d.e).points.length, 60);
});
test('PDF from R: turned numbers, open circles, and triangles with a wider error', async () => {
  const d = await pdf('rbase.pdf'), map = Axes.make(Shapes.axis(d.shapes, d.words, true), Shapes.axis(d.shapes, d.words, false)), y1 = [120, 310, 455, 690, 870, 1010], y2 = [80, 150, 290, 380, 510, 560];
  const read = (y) => Shapes.points(d.shapes, d.words, map.place(4, y), d.width, d.e).points;
  read(455).forEach((q, i) => close(map.Y.value([q.x, q.y]), y1[i], 0.3));
  read(290).forEach((q, i) => close(map.Y.value([q.x, q.y]), y2[i], map.Y.error([q.x, q.y], q.ey) + 0.05));
});
test('numbers along an axis: thousands, minus signs and powers', () => {
  const word = (str, x, size = 10, up = 0) => ({ str, at: [x, 100 - up], end: [x + 5 * str.length, 100 - up], mid: [x + 2.5 * str.length, 96.5 - up], dir: [1, 0], up: [0, -1], size, w: 5 * str.length });
  const values = (...w) => Shapes.numbers(w).map((n) => n.v);
  assert.deepEqual(values(word('−2.5', 0), word('10', 50), word('−3', 61, 7, 4), word('n=4', 90)), [-2.5, 0.001]);
  assert.equal(Shapes.numbers([word('1,000', 0)])[0].alt, 1000);
});
for (const dpi of ['100', '200']) test(`pixels at ${dpi} dpi: the reading error is honest`, () => {
  let T = truth.dose, img = png(`dose-${dpi}.png`), map = axesOf('dose', dpi, 'log');
  for (const k of ['a', 'b']) { // points that the other series does not cover
    const r = Pixels.points(img, map.place(T.x[9], T[k][9]));
    T.x.forEach((v, i) => { const p = map.place(v, T[k][i]); if (Math.abs(T.a[i] - T.b[i]) < 12) return; const [, q] = closest(r.points, p); close(q.x, p[0], q.e); close(q.y, p[1], q.e); });
  }
  T = truth.bars; img = png(`bars-${dpi}.png`); map = axesOf('bars', dpi, 'names');
  const { o, e } = T.axes[dpi], r = Pixels.bars(img, [o[0] + 0.42 * (e[0] - o[0]), o[1] - 20], true);
  assert.equal(r.boxes.length, 4);
  r.boxes.forEach(([x0, y0, x1], i) => {
    const q = { x: (x0 + x1) / 2, y: y0, w: 0, h: 0 }, one = map.Y.error([q.x, y0], 1);
    close(map.Y.value([q.x, y0]), T.v[i], one);
    close(map.Y.value([q.x, Pixels.whisker(img, q, true, -1, 200)]), T.v[i] + T.e[i], 1.5 * one); close(map.Y.value([q.x, Pixels.whisker(img, q, true, 1, 200, r.colour)]), T.v[i] - T.e[i], 1.5 * one);
  });
  T = truth.curves; img = png(`curves-${dpi}.png`); map = axesOf('curves', dpi);
  for (const [k, from] of [['p', 30], ['q', 130]]) {
    const { nodes } = Pixels.curve(img, map.place(T.t[from], T[k][from]));
    assert.ok(map.X.value(nodes[0]) < 1 && map.X.value(nodes.at(-1)) > 59);
    const off = nodes.map((n) => { const v = Math.max(0, Math.min(59.99, map.X.value(n))) * 3, i = Math.floor(v); return Math.abs(map.place(v / 3, T[k][i] + (v - i) * (T[k][i + 1] - T[k][i]))[1] - n[1]); }).sort((a, b) => a - b);
    assert.ok(off[Math.floor(0.95 * off.length)] < 0.6, `95% within 0.6 pixel, not ${off[Math.floor(0.95 * off.length)]}`);
  }
  T = truth.scatter; img = png(`scatter-${dpi}.png`); map = axesOf('scatter', dpi);
  const s = Pixels.points(img, map.place(T.x[4], T.y[4])), good = T.x.filter((v, i) => closest(s.points, map.place(v, T.y[i]))[0] < 2.5).length;
  assert.ok(good >= 54, `${good} of 60 points`);
});
test('nothing to read gives nothing', () => {
  const img = { width: 50, height: 50, data: new Uint8ClampedArray(10000).fill(255) };
  assert.equal(Pixels.points(img, [25, 25]), null); assert.equal(Pixels.curve(img, [25, 25]), null);
  assert.equal(Shapes.points([], [], [1, 1], 100, 0.1), null); assert.equal(Shapes.curve([], [1, 1], 100, 5), null); assert.equal(Shapes.axis([], [], true), null);
});

// ---------- the same in every tool: keep these ----------

test('tables: separators, quotes and numbers', () => {
  assert.deepEqual(Kit.parseCsv('\uFEFFa;b\r\n"x;1";"say ""hi"""\r\n\r\n'), [['a', 'b'], ['x;1', 'say "hi"']]);
  assert.deepEqual(Kit.parseCsv('a,b\n1,\n'), [['a', 'b'], ['1', '']]);
  assert.deepEqual(['12,4', '1.234,5', '1,234.5', '1.234.567', '-0.5', '1e-3', 'A1', '', '1,2,3'].map(Kit.number), [12.4, 1234.5, 1234.5, 1234567, -0.5, 0.001, null, null, null]);
  assert.equal(Kit.toCsv([['a;b', 1.5, '=1+1', '-3', null]], 'nl'), `\uFEFF"a;b";1,5;'=1+1;-3;\r\n`);
  assert.ok(Kit.isNewer('1.10.0', '1.9.3') && !Kit.isNewer('1.0.0', '1.0.0') && !Kit.isNewer('0.9.9', '1.0.0'));
});

test('Dutch and English have the same texts, and every text that is used exists', () => {
  const gaps = (s) => [...JSON.stringify(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const T of [TEXT, KIT_TEXT]) {
    assert.deepEqual(Object.keys(T.nl).sort(), Object.keys(T.en).sort());
    for (const k of Object.keys(T.nl)) {
      assert.deepEqual(gaps(T.nl[k]), gaps(T.en[k]), k);
      assert.equal(Array.isArray(T.nl[k]) && T.nl[k].length, Array.isArray(T.en[k]) && T.en[k].length, k);
    }
  }
  const source = read('index.html') + read('app.js') + read('kit.js');
  for (const [, k] of source.matchAll(/(?:data-t="|\bt\(')(\w+)["']/g)) if (!k.endsWith('_')) assert.ok(k in TEXT.nl || k in KIT_TEXT.nl, k);
});

test('every element that the code asks for is on the page', () => {
  const html = read('index.html');
  for (const [, id] of (read('app.js') + read('kit.js')).matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(html.includes(`id="${id}"`), id);
});

test('the build is one file that loads nothing from elsewhere', () => {
  execFileSync(process.execPath, [`${__dirname}/build.js`]);
  const html = read(`dist/${TOOL.file}`);
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href="(?!data:)|@import/);
});
