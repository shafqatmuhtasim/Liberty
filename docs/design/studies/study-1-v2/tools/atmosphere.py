"""Paints Liberty's atmosphere plates: one ridgeline at three times of day.

Every plate shares the same seed, so dawn, golden hour and night are the same
place under different light. Grain is baked into the image (texture lives in
the art, not in a global overlay). Run: python -I atmosphere.py <out_dir>
"""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, zoom

W, H = 2400, 1100
rng = np.random.default_rng(7)


def fbm2(w, h, scales, stretch=(1.0, 1.0), seed=0):
    r = np.random.default_rng(seed)
    acc = np.zeros((h, w))
    amp_total = 0
    for s, a in scales:
        gh, gw = max(2, int(h / (s * stretch[1]))), max(2, int(w / (s * stretch[0])))
        g = r.standard_normal((gh, gw))
        g = np.pad(g, 3, mode='wrap')
        up = zoom(g, ((h / gh), (w / gw)), order=3)
        oy, ox = int(3 * h / gh), int(3 * w / gw)
        up = up[oy:oy + h, ox:ox + w]
        acc += a * up
        amp_total += a
    acc /= amp_total
    return (acc - acc.mean()) / (acc.std() + 1e-9)


def fbm1(w, octaves, seed):
    r = np.random.default_rng(seed)
    x = np.linspace(0, 1, w)
    y = np.zeros(w)
    for f, a in octaves:
        pts = r.standard_normal(f + 4)
        y += a * np.interp(x * (f + 1), np.arange(f + 4), pts)
    return gaussian_filter(y, 2)


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def hexrgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float)


def lerp(a, b, t):
    t = np.asarray(t)[..., None] if np.ndim(t) else t
    return a + (b - a) * t


def vertical(stops):
    ys = np.linspace(0, 1, H)
    out = np.zeros((H, 3))
    pos = [p for p, _ in stops]
    cols = [hexrgb(c) for _, c in stops]
    for ch in range(3):
        out[:, ch] = np.interp(ys, pos, [c[ch] for c in cols])
    return np.repeat(out[:, None, :], W, axis=1)


YY, XX = np.mgrid[0:H, 0:W]
yn, xn = YY / H, XX / W

# Ridgelines, shared by every plate (far to near).
RIDGES = []
for i, (base, amp, rough) in enumerate([(0.58, 0.07, 8), (0.63, 0.10, 6), (0.69, 0.13, 5), (0.77, 0.15, 4), (0.88, 0.17, 3)]):
    prof = fbm1(W, [(rough, 1.0), (rough * 3, 0.35), (rough * 9, 0.12), (rough * 27, 0.04)], seed=100 + i)
    prof = (prof - prof.min()) / (prof.max() - prof.min())
    RIDGES.append(base - amp * prof + 0.012 * i * np.sin(np.linspace(0, 3.1, W) + i))

CLOUD = fbm2(W, H, [(260, 1.0), (110, 0.55), (40, 0.25), (14, 0.1)], stretch=(3.2, 1.0), seed=11)
CLOUD_LIGHT = fbm2(W, H, [(260, 1.0), (110, 0.55), (40, 0.25)], stretch=(3.2, 1.0), seed=11)
MIST = fbm2(W, H, [(300, 1.0), (90, 0.4)], stretch=(5.0, 1.0), seed=23)


def paint(p):
    img = vertical(p['sky'])
    # Sun or glow bloom.
    sx, sy, sr = p['sun']
    d = np.sqrt(((xn - sx) * (W / H)) ** 2 + (yn - sy) ** 2)
    img = lerp(img, hexrgb(p['sun_col']), p['sun_amt'] * np.exp(-(d / sr) ** 2))
    img = lerp(img, hexrgb(p['sun_core']), p['sun_amt'] * 0.9 * np.exp(-(d / (sr * 0.18)) ** 2))
    # Cloud banks: soft densities lit from the sun side.
    band = smooth(p['cloud_top'], p['cloud_top'] + 0.12, yn) * (1 - smooth(p['cloud_bot'] - 0.1, p['cloud_bot'], yn))
    dens = smooth(0.15, 1.6, CLOUD) * band * p['cloud_amt']
    shade = np.clip(0.5 + 0.5 * (CLOUD - np.roll(CLOUD, (-14, int(-30 * np.sign(sx - 0.5) or 1)), axis=(0, 1))), 0, 1)
    ccol = lerp(hexrgb(p['cloud_shadow']), hexrgb(p['cloud_lit']), shade)
    img = img * (1 - dens[..., None]) + ccol * dens[..., None]
    # Ridges with mist pooling in each valley.
    n = len(RIDGES)
    for i, r in enumerate(RIDGES):
        t = i / (n - 1)
        top = r[None, :]
        inside = smooth(top - 0.0015, top + 0.0015, yn)
        col = lerp(hexrgb(p['far']), hexrgb(p['near']), t ** 1.25)
        depth = yn - top
        mist = (0.12 + 0.88 * smooth(-0.01, p['mist_depth'] * (1 - 0.35 * t), depth)) * p['mist_amt'] * (0.8 + 0.2 * MIST)
        layer = col + (hexrgb(p['mist']) - col) * np.clip(mist, 0, 1)[..., None]
        rim = np.exp(-(np.maximum(depth, 0) / 0.004) ** 2) * inside * p.get('rim', 0) * (1 - t * 0.6)
        layer = layer + (hexrgb(p.get('rim_col', '#ffffff')) - layer) * rim[..., None]
        img = img * (1 - inside[..., None]) + layer * inside[..., None]
    # Low fog drifting over the near ridges.
    fog = smooth(p['fog_from'], 1.0, yn) * (0.75 + 0.25 * MIST) * p['fog_amt']
    img = lerp(img, hexrgb(p['mist']), np.clip(fog, 0, 1))
    if p.get('stars'):
        sr_ = np.random.default_rng(5)
        k = 900
        xs, ys = sr_.integers(0, W, k), sr_.integers(0, int(H * 0.5), k)
        mag = sr_.random(k) ** 3
        star = np.zeros((H, W))
        star[ys, xs] = mag
        star = gaussian_filter(star, 0.9) * 9
        star *= (1 - smooth(0.2, 0.52, yn))
        img = img + np.clip(star, 0, 1)[..., None] * 170
    if p.get('dither'):
        # Ordered 1-bit dither on the sky: quantised light, printed in 2px cells.
        bayer = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) / 16 - 0.47
        cell = 2
        th = np.kron(np.tile(bayer, (H // (4 * cell) + 1, W // (4 * cell) + 1)), np.ones((cell, cell)))[:H, :W]
        step = p['dither']
        sky_mask = 1 - smooth(0.5, 0.66, yn)
        q = np.floor(img / step + th[..., None]) * step
        img = img * (1 - sky_mask[..., None]) + q * sky_mask[..., None]
    g = np.random.default_rng(3).standard_normal((H, W)) * p['grain']
    g = g + gaussian_filter(np.random.default_rng(4).standard_normal((H, W)), 1.2) * p['grain'] * 1.6
    img = img + g[..., None]
    return Image.fromarray(np.clip(img[:, 60:W - 60], 0, 255).astype(np.uint8))


PLATES = {
    'dawn': dict(
        sky=[(0, '#A3BDDD'), (0.28, '#C9D6E8'), (0.48, '#EAE5EA'), (0.6, '#F8E8DC')],
        sun=(0.6, 0.57, 0.45), sun_col='#FCE3D2', sun_core='#FFF8F0', sun_amt=0.9,
        cloud_top=0.03, cloud_bot=0.48, cloud_amt=0.8, cloud_lit='#FFFFFF', cloud_shadow='#AEBBD0',
        far='#DADEE8', near='#7F8CA3', mist='#EEF0F4', mist_depth=0.16, mist_amt=0.72,
        fog_from=0.72, fog_amt=0.75, grain=3.2, rim=0.25, rim_col='#FBEADF'),
    'dusk': dict(
        sky=[(0, '#ACAFCD'), (0.25, '#D3BDCD'), (0.45, '#F0CDBA'), (0.6, '#F8DEC2')],
        sun=(0.3, 0.6, 0.38), sun_col='#FFD7A6', sun_core='#FFF1DA', sun_amt=0.9,
        cloud_top=0.05, cloud_bot=0.44, cloud_amt=0.6, cloud_lit='#FFE9D2', cloud_shadow='#BCA6BC',
        far='#D8B5B4', near='#6C5A72', mist='#F4DCCB', mist_depth=0.16, mist_amt=0.66,
        fog_from=0.74, fog_amt=0.6, grain=3.6, rim=0.55, rim_col='#FFD3A2'),
    'night': dict(
        sky=[(0, '#06070B'), (0.35, '#0C0F18'), (0.52, '#181A26'), (0.6, '#2A1E1E')],
        sun=(0.7, 0.62, 0.36), sun_col='#5A2A1A', sun_core='#8A3E22', sun_amt=0.55,
        cloud_top=0.08, cloud_bot=0.42, cloud_amt=0.35, cloud_lit='#2A2C3A', cloud_shadow='#0A0B11',
        far='#2E3244', near='#090A0F', mist='#2A2D3E', mist_depth=0.16, mist_amt=0.55,
        fog_from=0.78, fog_amt=0.55, grain=4.0, rim=0.45, rim_col='#7C4A38', stars=True, dither=9),
}

if __name__ == '__main__':
    out = sys.argv[1]
    for name in (sys.argv[2:] or PLATES):
        img = paint(PLATES[name])
        img.save(f'{out}/{name}.jpg', quality=90, subsampling=0)
        print(name, img.size)
