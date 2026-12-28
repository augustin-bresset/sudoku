"""Draws synthetic straightened sudoku grids to train the digit classifier.

Usage: python3 synth.py OUT_DIR COUNT SEED MNIST_DIR HAND_FONTS_DIR
Writes OUT_DIR/<seed>.gray (COUNT grids of 432 x 432 bytes) and OUT_DIR/<seed>.lab (COUNT x 81 bytes: digit, plus
10 when handwritten; 0 when the cell is empty or only holds notes or stains). extract.js then cuts the cells with
the very code used by the app, so that training and use see the same pictures.
"""
import hashlib, os, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

CELL, HI = 48, 96
rng = np.random.default_rng()

# ---------- Glyphs: every glyph is a mask in [0, 1], tightly cropped ----------

def crop(a):
    ys, xs = np.where(a > 0.2)
    return a[ys.min():ys.max() + 1, xs.min():xs.max() + 1] if len(xs) else None

def font_glyphs(path, index=0):
    """The nine digits drawn with a font, at a common scale, or None when the font has no usable digits."""
    try:
        font = ImageFont.truetype(path, 90, index=index)
        out = []
        for d in range(1, 10):
            im = Image.new('L', (200, 200))
            ImageDraw.Draw(im).text((50, 40), str(d), 255, font=font)
            g = crop(np.asarray(im, np.float32) / 255)
            if g is None or min(g.shape) < 4 or max(g.shape) > 180:
                return None
            out.append(g)
        return out
    except Exception:
        return None

def fit(g, size=24):
    im = Image.fromarray((g * 255).astype(np.uint8)).resize((size, size))
    a = np.asarray(im, np.float32).ravel()
    a = a - a.mean()
    return a / (np.linalg.norm(a) + 1e-6)

def load_fonts(paths, ref, minimum):
    fonts, seen = [], set()
    for p in paths:
        g = font_glyphs(p)
        if g is None:
            continue
        key = hashlib.md5(b''.join((x > 0.5).tobytes() for x in g)).hexdigest()
        # Symbol fonts and unusual scripts do not look like the reference digits.
        if key in seen or np.mean([fit(a) @ fit(b) for a, b in zip(g, ref)]) < minimum:
            continue
        seen.add(key)
        fonts.append(g)
    return fonts

# Pen strokes for the shapes that American handwriting data lacks: hooked 1, barred 7, open 4, straight 9...
STROKES = {
    1: [[[(.15, .38), (.62, 0), (.60, 1)]], [[(.1, .45), (.7, 0), (.62, 1)], [(.3, 1), (.95, 1)]], [[(.2, .25), (.6, 0), (.6, 1)]], [[(.05, .5), (.75, 0), (.55, 1)]]],
    2: [[[(.08, .22), (.3, .02), (.72, .03), (.85, .25), (.6, .58), (.05, .98), (.35, .95), (.95, .98)]], [[(.1, .2), (.45, 0), (.85, .2), (.55, .6), (.1, 1), (.9, 1)]]],
    3: [[[(.1, .1), (.5, 0), (.85, .2), (.45, .46), (.9, .72), (.5, 1), (.05, .88)]], [[(.1, .02), (.85, .02), (.42, .42), (.9, .68), (.5, 1), (.05, .9)]]],
    4: [[[(.5, 0), (.05, .65), (.95, .62)], [(.68, .32), (.62, 1)]], [[(.2, 0), (.12, .5), (.9, .5)], [(.8, 0), (.75, 1)]], [[(.65, 1), (.65, 0), (.02, .7), (.98, .7)]]],
    5: [[[(.25, .02), (.15, .45), (.6, .4), (.88, .68), (.5, 1), (.05, .9)], [(.22, .03), (.9, .02)]], [[(.9, .02), (.25, .04), (.18, .45), (.7, .42), (.85, .75), (.4, 1), (.05, .92)]]],
    6: [[[(.75, 0), (.25, .4), (.12, .78), (.5, 1), (.85, .75), (.5, .52), (.15, .72)]], [[(.6, 0), (.15, .55), (.3, .98), (.8, .9), (.75, .58), (.2, .65)]]],
    7: [[[(.05, .05), (.9, .03), (.4, 1)], [(.25, .5), (.88, .46)]], [[(.05, .2), (.08, .04), (.92, .04), (.45, 1)], [(.3, .52), (.85, .5)]], [[(.05, .05), (.9, .03), (.4, 1)]]],
    8: [[[(.8, .15), (.45, 0), (.15, .22), (.5, .47), (.85, .75), (.5, 1), (.12, .78), (.5, .47), (.82, .22), (.7, .06)]]],
    9: [[[(.85, .2), (.45, 0), (.1, .28), (.4, .52), (.85, .2), (.8, 1)]], [[(.8, .15), (.4, 0), (.1, .3), (.45, .5), (.85, .2), (.7, .8), (.3, 1), (.08, .9)]]],
}

def smooth(points, n=14):
    p = np.array([points[0]] + list(points) + [points[-1]], float)
    t = np.linspace(0, 1, n, endpoint=False)[:, None]
    out = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    return np.vstack(out + [p[-1:]])

def pen_glyph(d):
    shapes = STROKES[d]
    shape = shapes[rng.integers(len(shapes))]
    S = 120
    im = Image.new('L', (S * 2, S * 2))
    dr = ImageDraw.Draw(im)
    wide, width = rng.uniform(.45, .95), int(rng.integers(5, 13))
    angular = d in (1, 4, 7) and rng.random() < .8
    shift = rng.normal(0, .015, 2)
    for stroke in shape:
        pts = np.array(stroke) + rng.normal(0, .035, (len(stroke), 2)) + shift
        pts = pts if angular else smooth(pts)
        xy = [(S * .5 + x * S * wide, S * .5 + y * S) for x, y in pts]
        dr.line(xy, 255, width, joint='curve')
        for x, y in (xy[0], xy[-1]):
            dr.ellipse([x - width / 2, y - width / 2, x + width / 2, y + width / 2], fill=255)
    return crop(np.asarray(im, np.float32) / 255)

def distort(g, amount):
    """Slant, rotation and a gentle wave."""
    h, w = g.shape
    im = Image.fromarray((np.pad(g, ((h // 3,) * 2, (h // 2,) * 2)) * 255).astype(np.uint8))
    k, a = rng.normal(0, .18 * amount), rng.normal(0, 5 * amount)
    cy = im.size[1] / 2
    im = im.transform(im.size, Image.AFFINE, (1, k, -k * cy, 0, 1, 0), Image.BILINEAR).rotate(a, Image.BILINEAR)
    b = np.asarray(im, np.float32) / 255
    amp, ph = rng.normal(0, .02 * h * amount), rng.uniform(0, 6.3)
    rows = (np.arange(b.shape[0]) + 0).astype(int)
    b = np.stack([np.roll(b[r], int(round(amp * np.sin(ph + r / h * 4)))) for r in rows])
    return crop(b)

# ---------- Grids ----------

def paste(canvas, g, cx, cy, height, level):
    k = height / g.shape[0]
    w, h = max(3, int(g.shape[1] * k)), max(3, int(height))
    im = np.asarray(Image.fromarray((g * 255).astype(np.uint8)).resize((w, h), Image.LANCZOS), np.float32) / 255
    x, y = int(cx - w / 2), int(cy - h / 2)
    x0, y0, x1, y1 = max(0, x), max(0, y), min(canvas.shape[1], x + w), min(canvas.shape[0], y + h)
    if x1 <= x0 or y1 <= y0:
        return
    part = canvas[y0:y1, x0:x1]
    np.maximum(part, im[y0 - y:y1 - y, x0 - x:x1 - x] * level, out=part)

class Source:
    def __init__(self, mnist, hand_dir):
        ref = font_glyphs('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')
        listed = subprocess.run(['fc-list', ':charset=30-39', 'file'], capture_output=True, text=True).stdout
        paths = sorted({l.split(':')[0].strip() for l in listed.splitlines()})
        paths = [p for p in paths if not any(w in p.lower() for w in ('symbol', 'emoji', 'dingbat', 'math', 'braille', 'hand', 'script'))]
        rng.shuffle(paths)
        self.print = load_fonts(paths[:260], ref, .45)
        hand = [os.path.join(r, f) for r, _, fs in os.walk(hand_dir) for f in fs if f.endswith('.ttf') and 'roboto' not in f.lower()]
        hand = [p for p in hand if '/ofl/' in p or any(w in p for w in ('coming', 'crafty', 'homemade', 'permanent', 'rocksalt', 'schoolbell', 'sunrise', 'kristi', 'calligraffitti', 'cherry'))]
        rng.shuffle(hand)
        self.hand = load_fonts(hand[:120], ref, .25)
        x = np.fromfile(mnist + '/train-images-idx3-ubyte', np.uint8)[16:].reshape(-1, 28, 28)
        y = np.fromfile(mnist + '/train-labels-idx1-ubyte', np.uint8)[8:]
        self.mnist = [x[y == d] for d in range(10)]

    def written(self, d, style):
        """One handwritten digit. A grid keeps one style: a font, free pen strokes, or MNIST samples."""
        if style[0] == 'font':
            return distort(style[1][d - 1], .8)
        if style[0] == 'pen':
            return distort(pen_glyph(d), .8)
        a = self.mnist[d][rng.integers(len(self.mnist[d]))].astype(np.uint8)
        a = np.asarray(Image.fromarray(a).resize((112, 112), Image.BICUBIC), np.float32) / 255
        return distort(crop(np.clip((a - .25) * 2, 0, 1)), .5)

def grid(src):
    N = HI * 9
    ink = np.zeros((N, N), np.float32)
    lab = np.zeros(81, np.uint8)
    # Lines, slightly off as after an imperfect straightening.
    thin, thick = rng.uniform(1, 4), rng.uniform(3, 9)
    level = rng.uniform(.35, 1)
    offx, offy = rng.normal(0, 3, 10), rng.normal(0, 3, 10)
    im = Image.new('L', (N, N))
    dr = ImageDraw.Draw(im)
    for k in range(10):
        w = int(round(thick if k % 3 == 0 else thin))
        v = int(255 * (1 if k % 3 == 0 else level))
        dr.line([(k * HI + offx[k], 0), (k * HI + offx[k] + rng.normal(0, 3), N)], v, w)
        dr.line([(0, k * HI + offy[k]), (N, k * HI + offy[k] + rng.normal(0, 3))], v, w)
    ink = np.asarray(im, np.float32) / 255
    ink = ink * rng.uniform(.75, 1)

    font = src.print[rng.integers(len(src.print))]
    size = rng.uniform(.42, .78) * HI / max(g.shape[0] for g in font)
    pr_level = rng.uniform(.5, 1)
    pr_off = rng.normal(0, 4, 2)
    pick = rng.random()
    style = ('font', src.hand[rng.integers(len(src.hand))]) if pick < .4 else ('pen',) if pick < .72 else ('mnist',)
    hw_level, hw_size = rng.uniform(.35, 1), rng.uniform(.42, .85)
    filled = rng.uniform(.1, 1)
    notes = rng.random() < .3
    for i in range(81):
        cx, cy = (i % 9 + .5) * HI, (i // 9 + .5) * HI
        r = rng.random()
        if r < .36:
            d = int(rng.integers(1, 10))
            g = font[d - 1]
            paste(ink, g, cx + pr_off[0] + rng.normal(0, 2), cy + pr_off[1] + rng.normal(0, 2), g.shape[0] * size, pr_level)
            lab[i] = d
        elif r < .36 + .56 * filled:
            d = int(rng.integers(1, 10))
            g = src.written(d, style)
            if g is None:
                continue
            h = min(hw_size * HI * rng.uniform(.8, 1.15), .85 * HI * g.shape[0] / g.shape[1])
            room = max(1, (HI - h) / 2)
            paste(ink, g, cx + rng.normal(0, 7), cy + np.clip(rng.normal(0, 7), -room, room), h, hw_level * rng.uniform(.85, 1))
            lab[i] = 10 + d
        elif notes and rng.random() < .6:
            # Pencil notes: small digits in the corners or on a 3 x 3 pattern. To be ignored.
            h = rng.uniform(.17, .31) * HI
            for d in rng.choice(np.arange(1, 10), rng.integers(1, 6), replace=False):
                g = src.written(int(d), style) if rng.random() < .8 else font[d - 1]
                if g is not None:
                    col, row = ((d - 1) % 3, (d - 1) // 3) if rng.random() < .7 else rng.integers(0, 3, 2)
                    paste(ink, g, cx + (col - 1) * .29 * HI, cy + (row - 1) * .29 * HI, h, hw_level * .9)
        elif rng.random() < .3:
            # Stains, creases and stray pen marks.
            im = Image.new('L', (N, N))
            dr = ImageDraw.Draw(im)
            x, y = cx + rng.normal(0, 20), cy + rng.normal(0, 20)
            if rng.random() < .5:
                a, b = rng.uniform(3, 34, 2)
                dr.ellipse([x - a, y - b, x + a, y + b], fill=int(rng.uniform(40, 200)))
            else:
                dr.line([(x, y), (x + rng.normal(0, 50), y + rng.normal(0, 50))], int(rng.uniform(60, 220)), int(rng.integers(1, 6)))
            ink = np.maximum(ink, np.asarray(im.filter(ImageFilter.GaussianBlur(rng.uniform(0, 6))), np.float32) / 255)

    paper = np.ones((N, N), np.float32)
    if rng.random() < .35:  # printed tint behind some boxes
        for i in rng.choice(81, rng.integers(1, 12)):
            y, x = i // 9 * HI, i % 9 * HI
            tint = rng.uniform(.6, .92)
            if rng.random() < .5:
                yy, xx = np.mgrid[:HI, :HI]
                paper[y:y + HI, x:x + HI] = np.where((yy // 3 + xx // 3) % 2, tint, 1)
            else:
                paper[y:y + HI, x:x + HI] = tint
    img = paper * (1 - ink * rng.uniform(.55, .95))
    # Camera: resolution, blur, uneven light, noise.
    px = int(rng.integers(17, 60)) * 9
    im = Image.fromarray((img * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(abs(rng.normal(0, 2.2))))
    im = im.resize((px, px), Image.BOX)
    a = np.asarray(im, np.float32) + rng.normal(0, rng.uniform(.5, 7), (px, px))
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).resize((CELL * 9, CELL * 9), Image.BILINEAR)
    a = np.asarray(im, np.float32)
    yy, xx = np.mgrid[:CELL * 9, :CELL * 9] / (CELL * 9) - .5
    light = rng.uniform(.55, 1) * (1 + rng.normal(0, .2) * xx + rng.normal(0, .2) * yy)
    if rng.random() < .3:  # edge of a shadow
        t = rng.uniform(0, 6.3)
        light = light * (1 - rng.uniform(.1, .45) / (1 + np.exp(-(xx * np.cos(t) + yy * np.sin(t) - rng.uniform(-.3, .3)) * rng.uniform(8, 60))))
    return np.clip(a * light, 0, 255).astype(np.uint8), lab

if __name__ == '__main__':
    out, count, seed, mnist, hand = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4], sys.argv[5]
    rng = np.random.default_rng(seed)
    src = Source(mnist, hand)
    grids, labs = zip(*[grid(src) for _ in range(count)])
    np.stack(grids).tofile(f'{out}/{seed}.gray')
    np.stack(labs).tofile(f'{out}/{seed}.lab')
    print(seed, len(src.print), 'printed fonts,', len(src.hand), 'handwriting fonts')
