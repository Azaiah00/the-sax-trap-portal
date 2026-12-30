"""Builds everything in public/ that comes from brand/: optimised copies of the real logo files,
the "ST" monogram icons (set in the display face, outlined, on black), the film grain tile and the
share image (the real wordmark on black with one neon line). The logo itself is never redrawn.
Run:  python scripts/make-assets.py
"""
import os, random, shutil
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(ROOT, 'brand'); P = os.path.join(ROOT, 'public')
INK = (9, 9, 9); BONE = (244, 239, 233); RED = (229, 49, 40); HOT = (255, 74, 61)
for d in ('brand', 'brand/files', 'icons'): os.makedirs(os.path.join(P, d), exist_ok=True)

def fit_w(im, w): return im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)

# --- optimised copies for the interface ---
logo = Image.open(os.path.join(B, 'sax-trap-logo-transparent.png')).convert('RGBA')
fit_w(logo, 900).save(os.path.join(P, 'brand/logo.webp'), quality=90, method=6)
word = Image.open(os.path.join(B, 'sax-trap-wordmark-transparent.png')).convert('RGBA')
word = word.crop(word.getbbox())
fit_w(word, 1100).save(os.path.join(P, 'brand/wordmark.webp'), quality=92, method=6)
fit_w(word, 420).save(os.path.join(P, 'brand/wordmark-small.webp'), quality=92, method=6)
for i in range(1, 5):
    fit_w(Image.open(os.path.join(B, f'look-reference-{i}.jpg')).convert('RGB'), 1280).save(os.path.join(P, f'brand/look-{i}.webp'), quality=80, method=6)
fit_w(Image.open(os.path.join(B, 'the-sax-trap-vol-1-cover.jpg')).convert('RGB'), 900).save(os.path.join(P, 'brand/vol-1-cover.webp'), quality=84, method=6)

# --- originals, for the Brand kit download buttons ---
for f in ('sax-trap-logo-black.jpg', 'sax-trap-logo-transparent.png', 'sax-trap-wordmark-transparent.png', 'the-sax-trap-vol-1-cover.jpg'):
    shutil.copyfile(os.path.join(B, f), os.path.join(P, 'brand/files', f))

# --- film grain tile ---
random.seed(7)
g = Image.new('L', (128, 128))
g.putdata([random.randint(0, 255) for _ in range(128 * 128)])
Image.merge('RGBA', (g, g, g, Image.new('L', (128, 128), 255))).save(os.path.join(P, 'grain.png'), optimize=True)

# --- "ST" monogram: display face, outlined in bone, on the logo's black ---
# the self-hosted display face ships as woff2: unpack it to a ttf PIL can read (needs fonttools + brotli)
import tempfile
from fontTools.ttLib import TTFont
FONT = os.path.join(tempfile.gettempdir(), 'saxtrap-anton.ttf')
_f = TTFont(os.path.join(ROOT, 'node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2')); _f.flavor = None; _f.save(FONT)
def monogram(size, pad=0.0, glow=True):
    S = size * 4
    im = Image.new('RGB', (S, S), INK)
    if glow:
        bloom = Image.new('RGB', (S, S), INK)
        ImageDraw.Draw(bloom).ellipse((S * .15, S * .62, S * .85, S * 1.25), fill=(70, 14, 11))
        im = Image.blend(im, bloom.filter(ImageFilter.GaussianBlur(S * .12)), .9)
    d = ImageDraw.Draw(im)
    font = ImageFont.truetype(FONT, int(S * (0.56 - pad)))
    stroke = max(4, int(S * 0.014))
    box = d.textbbox((0, 0), 'ST', font=font, stroke_width=stroke)
    x = (S - (box[2] - box[0])) / 2 - box[0]; y = (S - (box[3] - box[1])) / 2 - box[1] - S * .03
    d.text((x, y), 'ST', font=font, fill=INK, stroke_width=stroke, stroke_fill=BONE)
    # one neon line under the letters
    ly = y + box[3] + S * .035; lx0 = S * (.26 + pad / 2); lx1 = S * (.74 - pad / 2)
    line = Image.new('RGB', (S, S), (0, 0, 0))
    ImageDraw.Draw(line).line((lx0, ly, lx1, ly), fill=RED, width=max(6, int(S * .02)))
    from PIL import ImageChops
    im = ImageChops.screen(im, line.filter(ImageFilter.GaussianBlur(S * .02)))
    ImageDraw.Draw(im).line((lx0, ly, lx1, ly), fill=HOT, width=max(3, int(S * .008)))
    return im.resize((size, size), Image.LANCZOS)

monogram(512).save(os.path.join(P, 'icons/icon-512.png'), optimize=True)
monogram(192).save(os.path.join(P, 'icons/icon-192.png'), optimize=True)
monogram(512, pad=0.14).save(os.path.join(P, 'icons/maskable-512.png'), optimize=True)
monogram(180).save(os.path.join(P, 'apple-touch-icon.png'), optimize=True)
monogram(64, glow=False).save(os.path.join(P, 'favicon.png'), optimize=True)
monogram(32, glow=False).save(os.path.join(P, 'favicon-32.png'), optimize=True)

# --- share image: the real wordmark on black with one neon line ---
W, H = 1200, 630
og = Image.new('RGB', (W, H), INK)
bloom = Image.new('RGB', (W, H), INK)
ImageDraw.Draw(bloom).ellipse((150, 380, 1050, 900), fill=(90, 18, 14))
og = Image.blend(og, bloom.filter(ImageFilter.GaussianBlur(120)), .85)
wm = fit_w(word, 860)
og.paste(wm, ((W - wm.width) // 2, 210), wm)
from PIL import ImageChops
ly = 210 + wm.height + 54
line = Image.new('RGB', (W, H), (0, 0, 0))
ImageDraw.Draw(line).line((170, ly, 1030, ly), fill=RED, width=10)
og = ImageChops.screen(og, line.filter(ImageFilter.GaussianBlur(14)))
ImageDraw.Draw(og).line((170, ly, 1030, ly), fill=HOT, width=3)
d = ImageDraw.Draw(og)
small = ImageFont.truetype(FONT, 30)
t = 'PRIVATE PORTAL'
tw = d.textlength(t, font=small) + 12 * (len(t) - 1)
x = (W - tw) / 2
for ch in t:
    d.text((x, ly + 44), ch, font=small, fill=(166, 160, 154)); x += d.textlength(ch, font=small) + 12
og.save(os.path.join(P, 'og.jpg'), quality=88, optimize=True)
print('assets written')
