// node check.js    Reads every figure in test-files/ and compares with the numbers it was drawn from.
const fs = require('node:fs'), vm = require('node:vm'), zlib = require('node:zlib');
globalThis.TOOL ??= require('./tool.js');
for (const f of ['kit-text', 'kit', 'axes', 'shapes', 'pixels']) require(`./${f}.js`);
const file = (f) => `${__dirname}/test-files/${f}`;
function png(name) { // 8 bit RGBA, not interlaced: what matplotlib writes
  const b = fs.readFileSync(file(name)), width = b.readUInt32BE(16), height = b.readUInt32BE(20), idat = [];
  for (let i = 8; i < b.length;) { const n = b.readUInt32BE(i); if (b.toString('latin1', i + 4, i + 8) === 'IDAT') idat.push(b.subarray(i + 8, i + 8 + n)); i += n + 12; }
  const raw = zlib.inflateSync(Buffer.concat(idat)), data = new Uint8ClampedArray(width * height * 4), row = width * 4;
  for (let y = 0; y < height; y++) for (let x = 0, t = raw[y * (row + 1)]; x < row; x++) {
    const a = x > 3 ? data[y * row + x - 4] : 0, u = y ? data[(y - 1) * row + x] : 0, c = x > 3 && y ? data[(y - 1) * row + x - 4] : 0, q = a + u - c, [pa, pu, pc] = [a, u, c].map((v) => Math.abs(q - v));
    data[y * row + x] = raw[y * (row + 1) + 1 + x] + [0, a, u, (a + u) >> 1, pa <= pu && pa <= pc ? a : pu <= pc ? u : c][t] & 255;
  }
  return { width, height, data };
}
let ready = false;
async function pdf(name, scale = 5) {
  if (!ready) { const w = console.log, v = console.warn; console.log = console.warn = () => {}; vm.runInThisContext(fs.readFileSync(`${__dirname}/vendor/pdf.js`, 'utf8').replace('var pdfjsLib', 'globalThis.pdfjsLib')); console.log = w; console.warn = v; ready = true; }
  const task = pdfjsLib.getDocument({ data: new Uint8Array(fs.readFileSync(file(name))), verbosity: 0 }), doc = await task.promise, page = await doc.getPage(1), view = page.getViewport({ scale });
  const out = { shapes: Shapes.read(await page.getOperatorList(), pdfjsLib.OPS, view.transform), words: Shapes.text((await page.getTextContent()).items, view.transform), width: view.width, height: view.height, e: 0.02 * scale };
  await task.destroy();
  return out;
}
module.exports = { png, pdf };
