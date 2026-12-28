# python3 make.py    (needs matplotlib)   Invented data, drawn as figures with known values. Writes *.pdf, *.png and truth.json.
import json, os, numpy as np, matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
os.chdir(os.path.dirname(os.path.abspath(__file__)))
plt.rcParams.update({'pdf.compression': 6, 'svg.hashsalt': '1', 'font.size': 9, 'path.simplify': False})
rng = np.random.default_rng(7); truth = {}
def save(name, fig, ax, dpi=(100, 200), **data):
    fig.tight_layout(); fig.canvas.draw()
    fig.savefig(name + '.pdf', metadata={'CreationDate': None})
    truth[name] = dict(data, axes={}, colors=data.get('colors'))
    for d in dpi:
        fig.savefig(f'{name}-{d}.png', dpi=d)
        w, h = fig.get_size_inches() * d
        px = lambda x, y: (lambda p: [float(p[0] * d / fig.dpi), float(h - p[1] * d / fig.dpi)])(ax.transData.transform((x, y)))
        truth[name]['axes'][str(d)] = {'o': px(ax.get_xlim()[0], ax.get_ylim()[0]), 'e': px(ax.get_xlim()[1], ax.get_ylim()[1]), 'xlim': list(ax.get_xlim()), 'ylim': list(ax.get_ylim())}
    plt.close(fig)
# 1. dose-response on a logarithmic axis: markers, error bars and a line
x = np.logspace(-2, 3, 11); a = 4 + 92 / (1 + (2.5 / x) ** 1.1); b = 6 + 80 / (1 + (60 / x) ** .9)
a = np.round(a + rng.normal(0, 2, 11), 2); b = np.round(b + rng.normal(0, 2, 11), 2); ea = np.round(rng.uniform(2, 6, 11), 2); eb = np.round(rng.uniform(2, 6, 11), 2)
fig, ax = plt.subplots(figsize=(5.2, 3.6))
ax.errorbar(x, a, ea, fmt='o', color='#1f5fa8', ms=6, capsize=3, lw=1, label='Compound A'); ax.errorbar(x, b, eb, fmt='s', color='#c2452d', ms=5.5, capsize=3, lw=1, label='Compound B')
ax.set_xscale('log'); ax.set_ylim(0, 115); ax.set_xlabel('Concentration (µM)'); ax.set_ylabel('Inhibition (%)'); ax.legend(frameon=False, loc='upper left')
save('dose', fig, ax, x=x.tolist(), a=a.tolist(), b=b.tolist(), ea=ea.tolist(), eb=eb.tolist(), colors=['#1f5fa8', '#c2452d'])
# 2. bars with error bars, names below
v = [12.4, 31.7, 24.9, 8.3]; e = [1.8, 3.1, 2.2, 1.1]
fig, ax = plt.subplots(figsize=(4, 3.2)); ax.bar(['Control', 'Heat', 'Acid', 'Both'], v, yerr=e, color='#8fb7a3', edgecolor='#222222', lw=.8, capsize=4, error_kw={'lw': 1}, width=.62); ax.set_ylabel('Activity (U/mg)'); ax.set_ylim(0, 40)
save('bars', fig, ax, v=v, e=e, colors=['#8fb7a3'])
# 3. two crossing curves
t = np.linspace(0, 60, 181); p = 1.8 * np.exp(-((t - 22) / 7) ** 2) + .25 + .006 * t; q = .2 + 1.5 / (1 + np.exp(-(t - 34) / 4))
fig, ax = plt.subplots(figsize=(5.2, 3.4)); ax.plot(t, p, color='#d08a00', lw=1.6); ax.plot(t, q, color='#5b3fa0', lw=1.6); ax.set_xlabel('Time (min)'); ax.set_ylabel('Absorbance (AU)'); ax.set_ylim(0, 2.5); ax.set_xlim(0, 60); ax.grid(alpha=.35, lw=.5)
save('curves', fig, ax, t=t.tolist(), p=p.tolist(), q=q.tolist(), colors=['#d08a00', '#5b3fa0'])
# 4. scatter with overlapping markers
sx = np.round(rng.uniform(0, 10, 60), 3); sy = np.round(2 + .8 * sx + rng.normal(0, 1.2, 60), 3)
fig, ax = plt.subplots(figsize=(4, 3.2)); ax.plot(sx, sy, 'o', ms=5, color='#2a7f62'); ax.set_xlabel('Reference'); ax.set_ylabel('Measured'); ax.set_xlim(-.5, 10.5); ax.set_ylim(-2, 14)
save('scatter', fig, ax, x=sx.tolist(), y=sy.tolist(), colors=['#2a7f62'])
json.dump(truth, open('truth.json', 'w'))
