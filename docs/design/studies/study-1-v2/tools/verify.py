"""Scores the evidence from verify.mjs. Run: python -I tools/verify.py <study_dir>
Writes tools/out/verification.json and prints a summary. Exit 1 on any hard failure."""
import json
import re
import sys
import numpy as np
from PIL import Image

study = sys.argv[1]
out = f'{study}/tools/out'
ev = json.load(open(f'{out}/evidence.json', encoding='utf-8'))
DPR = 2
BANNED = re.compile(r'(^|[\s,"\'])(serif|monospace|ui-monospace|ui-serif)($|[\s,"\'])|georgia|times|garamond|courier|consolas|menlo|monaco|mono|pixel|cascadia|baskerville|playfair|lora|merriweather', re.I)


def lin(c):
    c = c / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def wcag_l(rgb):
    l = lin(rgb)
    return 0.2126 * l[..., 0] + 0.7152 * l[..., 1] + 0.0722 * l[..., 2]


def wcag(a, b):
    la, lb = wcag_l(a), wcag_l(b)
    hi, lo = np.maximum(la, lb), np.minimum(la, lb)
    return (hi + 0.05) / (lo + 0.05)


def apca_y(rgb):
    c = (rgb / 255.0) ** 2.4
    y = 0.2126729 * c[..., 0] + 0.7151522 * c[..., 1] + 0.0721750 * c[..., 2]
    return np.where(y < 0.022, y + np.maximum(0.022 - y, 0) ** 1.414, y)


def apca(txt, bg):
    yt, yb = apca_y(txt), apca_y(bg)
    norm = (yb ** 0.56 - yt ** 0.57) * 1.14
    rev = (yb ** 0.65 - yt ** 0.62) * 1.14
    s = np.where(yb > yt, norm, rev)
    lc = np.where(yb > yt, np.where(s < 0.1, 0, s - 0.027), np.where(s > -0.1, 0, s + 0.027))
    lc = np.where(np.abs(yb - yt) < 0.0005, 0, lc)
    return lc * 100


def parse(c):
    n = [float(x) for x in re.findall(r'[\d.]+', c)]
    return np.array(n[:3]), (n[3] if len(n) > 3 else 1.0)


def px(img, rect, pad=0):
    x, y, w, h = [int(round(v * DPR)) for v in rect]
    H, W = img.shape[:2]
    x0, y0, x1, y1 = max(0, x - pad), max(0, y - pad), min(W, x + w + pad), min(H, y + h + pad)
    return img[y0:y1, x0:x1].reshape(-1, 3)


def band(img, box, inner, outer, round_=False):
    x, y, w, h = [v * DPR for v in box]
    H, W = img.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W]
    dx = np.maximum(np.maximum(x - xx, xx - (x + w)), 0)
    dy = np.maximum(np.maximum(y - yy, yy - (y + h)), 0)
    out_d = np.sqrt(dx ** 2 + dy ** 2)
    in_d = np.minimum(np.minimum(xx - x, x + w - xx), np.minimum(yy - y, y + h - yy))
    if round_:
        rr = np.hypot(xx - (x + w / 2), yy - (y + h / 2)) - w / 2
        out_d, in_d = np.where(rr > 0, rr, 0), np.where(rr <= 0, -rr, -1)
    sub = (slice(max(0, int(y) - 12), min(H, int(y + h) + 12)), slice(max(0, int(x) - 12), min(W, int(x + w) + 12)))
    i_m = (in_d[sub] >= inner[0]) & (in_d[sub] < inner[1])
    o_m = (out_d[sub] > outer[0]) & (out_d[sub] <= outer[1])
    s = img[sub]
    return s[i_m], s[o_m]


def oklab(rgb):
    l = lin(rgb.astype(float))
    M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]])
    M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]])
    lms = np.cbrt(l @ M1.T)
    return lms @ M2.T


REQUIRED_3 = {'.check', '.meter i.on', '.tape .cells i.on', '.send', '.btn.stay', '.knob', '.week .days i.kept', '.week .days i.fold', '.week .days i.now', '.btn.primary', '.field'}
result, hard = {}, []
for view, d in ev.items():
    r = {}
    full = np.asarray(Image.open(f'{out}/{view}-full.png').convert('RGB')).astype(float)
    bg = np.asarray(Image.open(f'{out}/{view}-notext.png').convert('RGB')).astype(float)
    noart = np.asarray(Image.open(f'{out}/{view}-noart.png').convert('RGB'))

    # Fonts: computed stacks, styles, and the faces Chrome actually rasterised.
    bad_fam = [f for f in d['fam'] if BANNED.search(f)]
    bad_style = {k: v for k, v in d['styles'].items() if k != 'normal'}
    bad_rendered = {k: v for k, v in d['rendered'].items() if BANNED.search(k) or k != 'Inter'}
    r['fonts'] = {'computed_stacks': d['fam'], 'font_styles': d['styles'], 'rendered_faces': d['rendered'],
                  'banned_stacks': bad_fam, 'non_normal_styles': bad_style, 'non_inter_glyphs': bad_rendered}
    if bad_fam or bad_style or bad_rendered:
        hard.append(f'{view}: fonts {bad_fam} {bad_style} {bad_rendered}')

    # Text contrast against the real raster behind each glyph run.
    rows = []
    for t in d['texts']:
        fg, a = parse(t['color'])
        a *= t['opacity']
        b = np.concatenate([px(bg, rc) for rc in t['rects']])
        if not len(b):
            continue
        f = fg * a + b * (1 - a)
        cr = np.percentile(wcag(f, b), 10)
        lc = np.percentile(np.abs(apca(f, b)), 10)
        large = t['size'] >= 24 or (t['size'] >= 18.66 and t['weight'] >= 700)
        need = 3.0 if large else 4.5
        need_lc = 45 if (t['size'] >= 36 or (t['size'] >= 24 and t['weight'] >= 600)) else 60
        rows.append({'text': t['text'], 'size': t['size'], 'weight': t['weight'], 'wcag': round(float(cr), 2), 'need': need,
                     'apca': round(float(lc), 1), 'need_lc': need_lc, 'disabled': t['disabled']})
    fails = [x for x in rows if x['wcag'] < x['need'] and not x['disabled']]
    apca_fails = [x for x in rows if x['apca'] < x['need_lc'] and not x['disabled']]
    r['text'] = {'count': len(rows), 'min_wcag': min(rows, key=lambda x: x['wcag']), 'min_apca': min(rows, key=lambda x: x['apca']),
                 'wcag_fails': fails, 'apca_fails': apca_fails, 'disabled': [x for x in rows if x['disabled']], 'all': rows}
    if fails:
        hard.append(f'{view}: {len(fails)} WCAG text fails')
    if apca_fails:
        hard.append(f'{view}: {len(apca_fails)} APCA text fails')

    # Non-text: the control's edge against what surrounds it.
    ctl = {}
    for c in d['controls']:
        inner, outer = band(full, c['box'], (0.5, 3.5), (0.5, 3.5), round_=c['sel'] == '.check')
        if not len(inner) or not len(outer):
            continue
        o = np.median(outer, axis=0)
        cr = float(np.median(wcag(inner, o)))
        k = c['sel']
        ctl.setdefault(k, []).append(cr)
    r['controls'] = {k: {'min': round(min(v), 2), 'n': len(v), 'required_3_to_1': k in REQUIRED_3} for k, v in ctl.items()}
    cf = [k for k, v in r['controls'].items() if v['required_3_to_1'] and v['min'] < 3]
    if cf:
        hard.append(f'{view}: controls under 3:1 {cf}')

    # Chroma budget on the UI alone (art hidden).
    lab = oklab(noart.reshape(-1, 3))
    C = np.hypot(lab[:, 1], lab[:, 2])
    h = (np.degrees(np.arctan2(lab[:, 2], lab[:, 1])) + 360) % 360
    chroma = C >= 0.02
    terra = chroma & (h >= 20) & (h <= 75)
    n = len(C)
    r['chroma'] = {'neutral_pct': round(100 * float((~chroma).sum()) / n, 2), 'terracotta_pct': round(100 * float(terra.sum()) / n, 2),
                   'other_chromatic_pct': round(100 * float((chroma & ~terra).sum()) / n, 2)}
    if view != 'lockdown':
        cb = r['chroma']
        if cb['neutral_pct'] < 95 or cb['terracotta_pct'] > 3 or cb['other_chromatic_pct'] > 1.5:
            hard.append(f'{view}: chroma budget {cb}')
    r['errors'] = d['errors']
    if d['errors']:
        hard.append(f'{view}: page errors {d["errors"]}')
    result[view] = r

json.dump({'hard_failures': hard, 'views': result}, open(f'{out}/verification.json', 'w', encoding='utf-8'), indent=1)
for view, r in result.items():
    t = r['text']
    print(f"\n== {view}")
    print(f"  fonts: rendered {r['fonts']['rendered_faces']}  styles {r['fonts']['font_styles']}  banned stacks {r['fonts']['banned_stacks']}")
    print(f"  text runs {t['count']}: min WCAG {t['min_wcag']['wcag']} ({t['min_wcag']['text']!r}, need {t['min_wcag']['need']}), "
          f"min APCA Lc {t['min_apca']['apca']} ({t['min_apca']['text']!r}, need {t['min_apca']['need_lc']})")
    for x in t['wcag_fails'] + t['apca_fails']:
        print('   FAIL', x)
    for x in t['disabled']:
        print('   (disabled, exempt)', x['text'], x['wcag'], x['apca'])
    print('  controls:', {k: v['min'] for k, v in r['controls'].items()})
    print('  chroma (art hidden):', r['chroma'])
print('\nHARD FAILURES:', hard or 'none')
sys.exit(1 if hard else 0)
