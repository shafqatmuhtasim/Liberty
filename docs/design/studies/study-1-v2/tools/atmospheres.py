"""Builds study-1-v2-atmospheres.png: the three moods in colour, then the same
three in greyscale with a squint blur, so hierarchy can be judged without hue.
Run after render.mjs: python -I tools/atmospheres.py <study_dir>"""
import sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

study = sys.argv[1]
moods = [('dawn', 'Misty dawn'), ('dusk', 'Golden hour'), ('paper', 'Paper, no photo')]
CW, CH, G, M, LBL = 1200, 750, 40, 60, 70
font = ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', 30)
small = ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', 24)
W = M * 2 + CW * 3 + G * 2
H = M + (LBL + CH) * 2 + G + M
sheet = Image.new('RGB', (W, H), '#F4F4F5')
d = ImageDraw.Draw(sheet)
for i, (key, name) in enumerate(moods):
    shot = Image.open(f'{study}/tools/out/mood-{key}.png').convert('RGB').resize((CW, CH), Image.LANCZOS)
    x = M + i * (CW + G)
    y = M
    d.text((x, y + 14), name, font=font, fill='#18181B')
    sheet.paste(shot, (x, y + LBL))
    squint = ImageOps.grayscale(shot).filter(ImageFilter.GaussianBlur(5)).convert('RGB')
    y2 = y + LBL + CH + G
    d.text((x, y2 + 14), f'{name}, greyscale squint', font=small, fill='#52525B')
    sheet.paste(squint, (x, y2 + LBL))
sheet.save(f'{study}/study-1-v2-atmospheres.png', optimize=True)
print(sheet.size)
