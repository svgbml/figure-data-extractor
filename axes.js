'use strict';
// From a place in the picture to a value, with the reading error, and from an error bar to a standard deviation.
// Places are in picture pixels: pixel 0 covers 0 to 1, y runs down.
const Axes = (() => {
  const forward = { linear: (v) => v, log: (v) => Math.log10(v), date: (v) => v };
  const back = { linear: (v) => v, log: (v) => 10 ** v, date: (v) => v };
  const cross = (a, b) => a[0] * b[1] - a[1] * b[0], sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  // An axis: { type, a: [x, y], b: [x, y], va, vb, e }; e is how well a and b are placed, in pixels.
  // The type 'names' has no numbers, only a direction.
  const problem = (axis) => {
    if (axis.type === 'names') return null;
    if (!axis.a || !axis.b) return 'place';
    if (!Number.isFinite(axis.va) || !Number.isFinite(axis.vb)) return 'value';
    if (axis.va === axis.vb) return 'same';
    if (axis.type === 'log' && (axis.va <= 0 || axis.vb <= 0)) return 'log';
    return Math.hypot(...sub(axis.a, axis.b)) < 5 ? 'close' : null;
  };
  // Works for a slightly turned scan as well: each axis keeps its own direction.
  function make(x, y) {
    if (problem(x) || problem(y) || (x.type === 'names' && y.type === 'names')) return null;
    let u = x.type === 'names' ? null : sub(x.b, x.a), v = y.type === 'names' ? null : sub(y.b, y.a);
    u ??= [-v[1], v[0]];
    v ??= [u[1], -u[0]];
    const det = cross(u, v);
    if (Math.abs(det) < 0.05 * Math.hypot(...u) * Math.hypot(...v)) return null; // the axes run the same way
    const side = (axis, dir, share) => {
      if (axis.type === 'names') return { value: () => null, error: () => null, place: null };
      const fa = forward[axis.type](axis.va), d = forward[axis.type](axis.vb) - fa, len = Math.hypot(...dir), f = back[axis.type];
      return {
        value: (p) => f(fa + share(p) * d),
        // Half the range of values that fits the place, given the error of the reading and of both axis marks.
        error: (p, e) => {
          const s = share(p), off = Math.hypot(e, axis.e * (1 - s), axis.e * s) / len * Math.abs(d);
          return (f(fa + s * d + off) - f(fa + s * d - off)) / 2;
        },
        share: (value) => (forward[axis.type](value) - fa) / d,
      };
    };
    const X = side(x, u, (p) => cross(sub(p, x.a), v) / det), Y = side(y, v, (p) => cross(u, sub(p, y.a)) / det);
    return { X, Y, u, v,
      place(vx, vy) { // the way back, only with numbers on both axes
        const s = X.share(vx), r = Y.share(vy), ox = [x.a[0] + s * u[0], x.a[1] + s * u[1]], oy = [y.a[0] + r * v[0], y.a[1] + r * v[1]];
        const k = cross(sub(oy, ox), u) / cross(v, u);
        return [ox[0] + k * v[0], ox[1] + k * v[1]];
      } };
  }
  // Digits that mean something: two for the error, and the value to the same place.
  function rounded(value, error) {
    if (value === null || !Number.isFinite(value)) return null;
    const digits = error > 0 ? Math.min(12, Math.max(0, 1 - Math.floor(Math.log10(error)))) : 6;
    return Number(value.toFixed(digits));
  }

  // ---------- error bars ----------
  function beta(x, a, b) { // regularised incomplete beta function, continued fraction (Lentz)
    if (x <= 0 || x >= 1) return x <= 0 ? 0 : 1;
    if (x > (a + 1) / (a + b + 2)) return 1 - beta(1 - x, b, a);
    const g = (z) => { const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.001208650973866179, -0.000005395239384953]; const t = z + 5.5; return (z + 0.5) * Math.log(t) - t + Math.log(2.5066282746310005 * c.reduce((s, k, i) => s + k / (z + 1 + i), 1.000000000190015) / z); };
    let c = 1, d = 1 - (a + b) * x / (a + 1); d = 1 / d;
    let h = d;
    for (let m = 1; m < 300; m++) {
      for (const n of [m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m)), -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1))]) { d = 1 / (1 + n * d); c = 1 + n / c; h *= c * d; }
      if (Math.abs(c * d - 1) < 1e-13) break;
    }
    return Math.exp(g(a + b) - g(a) - g(b) + a * Math.log(x) + b * Math.log(1 - x)) * h / a;
  }
  function t975(df) { // two-sided 95% value of Student's t
    let lo = 0, hi = 1000;
    for (let i = 0; i < 100; i++) { const t = (lo + hi) / 2; if (beta(df / (df + t * t), df / 2, 0.5) > 0.05) lo = t; else hi = t; }
    return (lo + hi) / 2;
  }
  // half: length of one side; kind: 'sd', 'sem', 'ci' or 'unknown'; n: number of measurements per point.
  function sd(half, kind, n) {
    if (half === null || kind === 'unknown') return null;
    if (kind === 'sd') return half;
    if (!(Number.isInteger(n) && n > 1)) return null;
    return half * Math.sqrt(n) / (kind === 'ci' ? t975(n - 1) : 1);
  }
  return { make, problem, rounded, sd, t975, forward, back };
})();
globalThis.Axes = Axes;
